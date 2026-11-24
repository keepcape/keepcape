import { convertBase64ToArrayBuffer } from '@foxycape/core/kernal/common/buffer'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IOPFSWorker } from '@/fileVisitor'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { HARMONY_FS_CHUNK_BYTES } from '../../src-harmony/src/harmonyFs'
import { HarmonyFileVisitor } from '../../src-harmony/src/HarmonyFileVisitor'

const CACHE = '/data/files/cache/resource/'

const { callHarmony } = vi.hoisted(() => ({
  callHarmony: vi.fn(),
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

const files = new Map<string, Uint8Array>()

const encode = (bytes: Uint8Array) => {
  let binary = ''
  for (const byte of bytes) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary)
}

const writeAt = (path: string, offset: number, data: string, truncate: boolean) => {
  const incoming = data ? new Uint8Array(convertBase64ToArrayBuffer(data)) : new Uint8Array(0)
  const current = truncate ? new Uint8Array(0) : (files.get(path) ?? new Uint8Array(0))
  const size = Math.max(current.byteLength, offset + incoming.byteLength)
  const next = new Uint8Array(size)
  next.set(current.subarray(0, Math.min(current.byteLength, size)))
  if (incoming.byteLength > 0) {
    next.set(incoming, offset)
  }
  files.set(path, next)
}

const installBridge = () => {
  callHarmony.mockImplementation(async (method: string, args?: { path?: string; dest?: string; data?: string; offset?: number; length?: number; truncate?: boolean; url?: string; fileName?: string }) => {
    if (method === 'getCacheDirectory') {
      return CACHE
    }
    if (method === 'saveImage') {
      return { uri: 'gallery://photo' }
    }
    if (method === 'saveDocument' || method === 'saveAppDocument') {
      return { uri: 'file://docs/notes.md' }
    }
    if (method === 'fsStat') {
      const stored = files.get(args?.path ?? '')
      if (!stored) {
        return { exists: false, size: 0, directory: false }
      }
      return { exists: true, size: stored.byteLength, directory: false }
    }
    if (method === 'fsRead') {
      const stored = files.get(args?.path ?? '')
      const offset = args?.offset ?? 0
      const length = args?.length ?? 0
      if (!stored || offset >= stored.byteLength || length <= 0) {
        return { data: '' }
      }
      return { data: encode(stored.subarray(offset, Math.min(stored.byteLength, offset + length))) }
    }
    if (method === 'fsWrite') {
      writeAt(args?.path ?? '', args?.offset ?? 0, args?.data ?? '', args?.truncate === true)
      return null
    }
    if (method === 'fsRemove') {
      files.delete(args?.path ?? '')
      return null
    }
    if (method === 'fsRename') {
      const source = files.get(args?.path ?? '')
      if (!source || !args?.dest) {
        return false
      }
      files.delete(args.path ?? '')
      files.set(args.dest, source)
      return true
    }
    if (method === 'fsDirectorySize') {
      const root = args?.path ?? ''
      let total = 0
      for (const [path, stored] of files) {
        if (path === root || path.startsWith(`${root}/`)) {
          total += stored.byteLength
        }
      }
      return total
    }
    return null
  })
}

describe('HarmonyFileVisitor', () => {
  beforeEach(() => {
    files.clear()
    installBridge()
  })

  afterEach(() => {
    callHarmony.mockReset()
    files.clear()
  })

  it('reads a private file from the app cache directory', async () => {
    files.set(`${CACHE}books/book.epub`, new TextEncoder().encode('opfs-bytes'))
    const readFile = vi.fn()
    const visitor = new HarmonyFileVisitor(httpClient, storage, { readFile } as unknown as IOPFSWorker)

    const opened = await visitor.readFile('books/book.epub')
    expect(await opened.text()).toBe('opfs-bytes')
    expect(readFile).not.toHaveBeenCalled()
    expect(new TextDecoder().decode(await visitor.readFileChunk('books/book.epub', 1, 3))).toBe('pfs')
    expect(await visitor.getCacheDirectory()).toBe(CACHE)
    expect(callHarmony.mock.calls.filter((call) => call[0] === 'getCacheDirectory')).toHaveLength(1)
  })

  it('returns an empty blob when the private file is missing', async () => {
    const readFile = vi.fn()
    const visitor = new HarmonyFileVisitor(httpClient, storage, { readFile } as unknown as IOPFSWorker)

    await expect(visitor.readFile('books/missing.epub')).resolves.toEqual(new Blob())
    await expect(visitor.exists('books/missing.epub')).resolves.toBe(false)
    await expect(visitor.getFileLength('books/missing.epub')).resolves.toBe(0)
    expect(readFile).not.toHaveBeenCalled()
  })

  it('keeps the native cache root when a folder is assigned', async () => {
    const visitor = new HarmonyFileVisitor(httpClient, storage, {} as IOPFSWorker)
    await visitor.setCacheDirectory('cache')
    await expect(visitor.getCacheDirectory()).resolves.toBe(CACHE)
    expect(visitor.supportFileSystem()).toBe(true)
  })

  it('writes a private file in chunks and removes it when a later chunk fails', async () => {
    const visitor = new HarmonyFileVisitor(httpClient, storage, {} as IOPFSWorker)
    const payload = new Uint8Array(HARMONY_FS_CHUNK_BYTES + 3)
    payload.set([9], HARMONY_FS_CHUNK_BYTES + 2)
    const file = new File([payload], 'book.epub')
    const slices: Array<[number, number]> = []
    vi.spyOn(file, 'slice').mockImplementation((start = 0, end = file.size) => {
      const from = Number(start)
      const to = Number(end)
      slices.push([from, to])
      return new Blob([payload.subarray(from, to)])
    })

    const saved = await visitor.saveFile(file, 'books/a.epub', { opfs: true })
    expect(saved).toBe(`${CACHE}books/a.epub`)
    expect(slices).toEqual([
      [0, HARMONY_FS_CHUNK_BYTES],
      [HARMONY_FS_CHUNK_BYTES, HARMONY_FS_CHUNK_BYTES + 3],
    ])
    expect(files.get(saved)?.byteLength).toBe(payload.byteLength)
    expect(files.get(saved)?.[HARMONY_FS_CHUNK_BYTES + 2]).toBe(9)

    callHarmony.mockImplementation(async (method: string, args?: { path?: string; data?: string; offset?: number; truncate?: boolean }) => {
      if (method === 'getCacheDirectory') {
        return CACHE
      }
      if (method === 'fsWrite' && args?.truncate !== true) {
        throw new Error('disk full')
      }
      if (method === 'fsWrite') {
        writeAt(args?.path ?? '', args?.offset ?? 0, args?.data ?? '', true)
        return null
      }
      if (method === 'fsRemove') {
        files.delete(args?.path ?? '')
        return null
      }
      return null
    })
    const broken = new Uint8Array(HARMONY_FS_CHUNK_BYTES + 1)
    await expect(visitor.saveFile(new Blob([broken]), 'books/broken.epub', { opfs: true })).rejects.toThrow(
      'disk full',
    )
    expect(files.has(`${CACHE}books/broken.epub`)).toBe(false)
  })

  it('sends an image to the gallery and a markdown export into the app directory', async () => {
    const visitor = new HarmonyFileVisitor(httpClient, storage, {} as IOPFSWorker)
    const image = new Blob(['png'], { type: 'image/png' })
    const markdown = new Blob(['# notes'], { type: 'text/markdown' })

    await expect(visitor.saveFile(image, 'photo.png')).resolves.toBe('gallery://photo')
    await expect(visitor.saveFile(markdown, 'notes.md', { externalStorage: true })).resolves.toBe(
      'file://docs/notes.md',
    )

    expect(callHarmony).toHaveBeenCalledWith('saveImage', expect.objectContaining({ fileName: 'photo.png' }))
    expect(callHarmony).toHaveBeenCalledWith(
      'saveAppDocument',
      expect.objectContaining({ fileName: 'notes.md' }),
    )
    expect(callHarmony).toHaveBeenCalledTimes(2)
  })

  it('asks the system document picker when the caller chooses a location', async () => {
    const visitor = new HarmonyFileVisitor(httpClient, storage, {} as IOPFSWorker)
    const markdown = new Blob(['# notes'], { type: 'text/markdown' })

    await expect(visitor.saveFile(markdown, 'notes.md', { chooseLocation: true })).resolves.toBe(
      'file://docs/notes.md',
    )
    expect(callHarmony).toHaveBeenCalledWith(
      'saveDocument',
      expect.objectContaining({ fileName: 'notes.md' }),
    )
  })

  it('stores a ranged download under the cache directory without reading it back', async () => {
    const bytes = new Uint8Array([1, 2, 3, 4])
    const client = {
      ...httpClient,
      getRange: async () => ({
        data: bytes,
        status: 206,
        totalSize: bytes.byteLength,
        partial: true,
      }),
    } as IHttpClient
    const visitor = new HarmonyFileVisitor(client, storage, {} as IOPFSWorker)

    const saved = await visitor.downloadFile('https://example.com/book.epub', 'books/remote.epub')
    expect(saved).toEqual({ filePath: `${CACHE}books/remote.epub` })
    expect(Array.from(files.get(saved.filePath) ?? [])).toEqual([1, 2, 3, 4])
    expect(callHarmony.mock.calls.some((call) => call[0] === 'fsRead')).toBe(false)
    expect(callHarmony).toHaveBeenCalledWith(
      'fsRename',
      expect.objectContaining({
        path: `${CACHE}books/remote.epub.part`,
        dest: `${CACHE}books/remote.epub`,
      }),
    )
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
