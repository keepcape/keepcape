import { afterEach, describe, expect, it, vi } from 'vitest'
import { HarmonyFileImporter, streamBlobToOpfs } from '../../src-harmony/src/HarmonyFileImporter'
import type { IFileVisitor } from '@/fileVisitor'

const { supportFilePicker, supportOPFS } = vi.hoisted(() => ({
  supportFilePicker: vi.fn(() => true),
  supportOPFS: vi.fn(() => true),
}))

vi.mock('@/fileVisitor/browserSupport', () => ({
  supportFilePicker: () => supportFilePicker(),
  supportOPFS: () => supportOPFS(),
}))

const getSimpleId = vi.fn(async (file: Blob | string) => {
  if (typeof file === 'string') {
    return `simple-${file}`
  }
  return `simple-${await file.text()}`
})

const createVisitor = (overrides?: Partial<IFileVisitor>) =>
  ({
    readFile: async (handle: string) => new Blob([handle]),
    getFileLength: async () => 12,
    getFileName: async (handle: string) => handle.split('/').pop() ?? handle,
    getCacheDirectory: async () => '',
    saveFile: async (_data: Blob, fileName: string) => `cache/${fileName}`,
    ...overrides,
  }) as IFileVisitor

type StoredChunk = { position: number; bytes: Uint8Array }

const installOpfs = () => {
  const files = new Map<string, StoredChunk[]>()
  const removed: string[] = []
  const directory = (prefix: string) => ({
    getDirectoryHandle: async (name: string) => directory(prefix ? `${prefix}/${name}` : name),
    getFileHandle: async (name: string) => {
      const path = prefix ? `${prefix}/${name}` : name
      return {
        createWritable: async () => ({
          write: async (command: { position: number; data: ArrayBuffer }) => {
            const chunks = files.get(path) ?? []
            chunks.push({ position: command.position, bytes: new Uint8Array(command.data) })
            files.set(path, chunks)
          },
          close: async () => undefined,
          abort: async () => {
            files.delete(path)
          },
        }),
      }
    },
    removeEntry: async (name: string) => {
      const path = prefix ? `${prefix}/${name}` : name
      removed.push(path)
      files.delete(path)
    },
  })
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value: { getDirectory: async () => directory('') },
  })
  return { files, removed }
}

const mergedBytes = (chunks: StoredChunk[]) => {
  const size = chunks.reduce((max, chunk) => Math.max(max, chunk.position + chunk.bytes.byteLength), 0)
  const merged = new Uint8Array(size)
  for (const chunk of chunks) {
    merged.set(chunk.bytes, chunk.position)
  }
  return merged
}

describe('HarmonyFileImporter', () => {
  afterEach(() => {
    vi.clearAllMocks()
    supportFilePicker.mockReturnValue(true)
    supportOPFS.mockReturnValue(true)
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {},
    })
  })

  it('streams a picked file into OPFS in slices without reading the whole blob at once', async () => {
    const opfs = installOpfs()
    const saveFile = vi.fn()
    const importer = new HarmonyFileImporter(createVisitor({ saveFile }), { getSimpleId })
    const file = new File(['abcdefghij'], 'a.epub')
    const slices: Array<[number, number]> = []
    vi.spyOn(file, 'slice').mockImplementation((start = 0, end = file.size) => {
      slices.push([Number(start), Number(end)])
      return new Blob([new TextEncoder().encode('abcdefghij').subarray(Number(start), Number(end))])
    })
    const result = await importer.importFile(file, { fileName: 'a.epub' })
    expect(saveFile).not.toHaveBeenCalled()
    expect(result.opfs).toBe(true)
    expect(result.handle).toMatch(/^books\/[0-9a-f-]+\.epub$/i)
    expect(slices).toEqual([[0, 10]])
    const written = opfs.files.get(String(result.handle))
    expect(new TextDecoder().decode(mergedBytes(written ?? []))).toBe('abcdefghij')
  })

  it('writes each slice and releases it before reading the next', async () => {
    const opfs = installOpfs()
    const file = new File(['abcdefghij'], 'a.epub')
    await streamBlobToOpfs('books/part.epub', file, 4)
    const written = opfs.files.get('books/part.epub') ?? []
    expect(written.map((chunk) => chunk.position)).toEqual([0, 4, 8])
    expect(written.map((chunk) => chunk.bytes.byteLength)).toEqual([4, 4, 2])
    expect(new TextDecoder().decode(mergedBytes(written))).toBe('abcdefghij')
  })

  it('keeps a file that is already in the book cache', async () => {
    const saveFile = vi.fn()
    const getDirectory = vi.fn()
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: { getDirectory },
    })
    const importer = new HarmonyFileImporter(createVisitor({ saveFile }), { getSimpleId })
    const result = await importer.importFile('books/already.epub', { fileName: 'already.epub' })
    expect(saveFile).not.toHaveBeenCalled()
    expect(getDirectory).not.toHaveBeenCalled()
    expect(result.handle).toBe('books/already.epub')
    expect(result.opfs).toBe(true)
  })

  it('does not keep the picker handle when the private copy cannot be written', async () => {
    Object.defineProperty(navigator, 'storage', {
      configurable: true,
      value: {
        getDirectory: async () => {
          throw new Error('opfs unavailable')
        },
      },
    })
    const importer = new HarmonyFileImporter(createVisitor(), { getSimpleId })
    const file = new File(['web-book'], 'a.epub')
    await expect(importer.importFile(file)).rejects.toThrow('Unable to access the file')
    expect(getSimpleId).not.toHaveBeenCalled()
  })

  it('does not keep the picker handle when the private copy cannot be read back', async () => {
    const opfs = installOpfs()
    const importer = new HarmonyFileImporter(
      createVisitor({
        getFileLength: async () => 0,
      }),
      { getSimpleId },
    )
    const file = new File(['web-book'], 'a.epub')
    await expect(importer.importFile(file)).rejects.toThrow('Unable to access the file')
    expect(getSimpleId).not.toHaveBeenCalled()
    expect(opfs.removed.some((path) => path.startsWith('books/') && path.endsWith('.epub'))).toBe(true)
  })
})
