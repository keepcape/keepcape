import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IOPFSWorker } from '@/fileVisitor'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HarmonyFileVisitor } from '../../src-harmony/src/HarmonyFileVisitor'

const { callHarmony } = vi.hoisted(() => ({
  callHarmony: vi.fn(async (method: string) => {
    if (method === 'saveImage') {
      return { uri: 'gallery://photo' }
    }
    if (method === 'saveDocument') {
      return { uri: 'file://docs/notes.md' }
    }
    return null
  }),
}))

vi.mock('../../src-harmony/src/HarmonyBridge', () => ({
  callHarmony: (...args: unknown[]) => callHarmony(...args),
}))

const storage = {
  get: async () => undefined,
  find: async () => undefined,
  filter: async () => [],
  getAll: async () => new Map(),
  set: async () => undefined,
  count: async () => 0,
  delete: async () => undefined,
  dropTable: async () => undefined,
  getTableNames: async () => [],
} as IKVStorage

const httpClient = {
  get: async () => new Blob(),
  post: async () => ({}),
  getConfig: async (_urls: unknown, defaultValue: unknown) => defaultValue,
} as IHttpClient

const installDirectory = (root: FileSystemDirectoryHandle) => {
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value: { getDirectory: async () => root },
  })
}

const missing = async () => {
  throw new DOMException('not found', 'NotFoundError')
}

const installBridge = () => {
  callHarmony.mockImplementation(async (method: string) => {
    if (method === 'saveImage') {
      return { uri: 'gallery://photo' }
    }
    if (method === 'saveDocument') {
      return { uri: 'file://docs/notes.md' }
    }
    return null
  })
}

describe('HarmonyFileVisitor', () => {
  beforeEach(() => {
    installBridge()
  })

  afterEach(() => {
    callHarmony.mockReset()
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {},
    })
  })

  it('returns the OPFS file from the main thread and slices that blob', async () => {
    const file = new File(['opfs-bytes'], 'book.epub', { type: 'application/epub+zip' })
    const books = {
      getDirectoryHandle: missing,
      getFileHandle: async (name: string) => {
        if (name === 'book.epub') {
          return { getFile: async () => file }
        }
        return missing()
      },
    }
    installDirectory({
      getDirectoryHandle: async (name: string) => (name === 'books' ? books : missing()),
      getFileHandle: missing,
    } as unknown as FileSystemDirectoryHandle)
    const readFile = vi.fn()
    const visitor = new HarmonyFileVisitor(httpClient, storage, { readFile } as unknown as IOPFSWorker)

    const opened = await visitor.readFile('books/book.epub')
    expect(opened).toBe(file)
    expect(readFile).not.toHaveBeenCalled()
    expect(new TextDecoder().decode(await visitor.readFileChunk('books/book.epub', 1, 3))).toBe('pfs')
  })

  it('uses the shared visitor when the main-thread file is missing', async () => {
    installDirectory({
      getDirectoryHandle: missing,
      getFileHandle: missing,
    } as unknown as FileSystemDirectoryHandle)
    const fallback = new File(['worker-bytes'], 'missing.epub')
    const readFile = vi.fn(async () => fallback)
    const visitor = new HarmonyFileVisitor(httpClient, storage, { readFile } as unknown as IOPFSWorker)

    await expect(visitor.readFile('books/missing.epub')).resolves.toBe(fallback)
    expect(readFile).toHaveBeenCalledWith('books/missing.epub')
  })

  it('sends an image to the gallery and a markdown export to the document picker', async () => {
    const visitor = new HarmonyFileVisitor(httpClient, storage, {} as IOPFSWorker)
    const image = new Blob(['png'], { type: 'image/png' })
    const markdown = new Blob(['# notes'], { type: 'text/markdown' })

    await expect(visitor.saveFile(image, 'photo.png')).resolves.toBe('gallery://photo')
    await expect(visitor.saveFile(markdown, 'notes.md', { externalStorage: true })).resolves.toBe(
      'file://docs/notes.md',
    )
    await visitor.saveFile(new Blob(['book']), 'books/a.epub', { opfs: true })

    expect(callHarmony).toHaveBeenCalledWith('saveImage', expect.objectContaining({ fileName: 'photo.png' }))
    expect(callHarmony).toHaveBeenCalledWith(
      'saveDocument',
      expect.objectContaining({ fileName: 'notes.md' }),
    )
    expect(callHarmony).toHaveBeenCalledTimes(2)
  })

  it('opens a staged image share and treats a dismissed panel as a cancel', async () => {
    const visitor = new HarmonyFileVisitor(httpClient, storage, {} as IOPFSWorker)
    const image = new Blob(['png'], { type: 'image/png' })
    await visitor.prepareShare(image, 'keepcape.png')
    await expect(visitor.share(image, 'keepcape.png')).resolves.toBeUndefined()
    expect(callHarmony).toHaveBeenNthCalledWith(1, 'stageShare', expect.objectContaining({ fileName: 'keepcape.png' }))
    expect(callHarmony).toHaveBeenNthCalledWith(2, 'showShare')

    callHarmony.mockImplementation(async (method: string) => {
      if (method === 'showShare') {
        throw new Error('AbortError')
      }
      return null
    })
    await expect(visitor.share(image, 'keepcape.png')).rejects.toMatchObject({ name: 'AbortError' })
  })

  it('opens a saved document with the system viewer', async () => {
    const visitor = new HarmonyFileVisitor(httpClient, storage, {} as IOPFSWorker)
    await visitor.showFile('file://docs/notes.md')
    expect(callHarmony).toHaveBeenCalledWith('showFile', { url: 'file://docs/notes.md' })
  })
})
