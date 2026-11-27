import { afterEach, describe, expect, it, vi } from 'vitest'
import { HarmonyFileImporter } from '../../src-harmony/src/HarmonyFileImporter'
import type { IFileVisitor } from '@/fileVisitor'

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
    deleteFile: async () => undefined,
    saveFile: async (_data: Blob, fileName: string) => `/data/files/cache/resource/${fileName}`,
    ...overrides,
  }) as IFileVisitor

describe('HarmonyFileImporter', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('stores the picked file through the private save path', async () => {
    const file = new File(['abcdefghij'], 'a.epub')
    const saveFile = vi.fn(async (data: Blob, fileName: string) => {
      expect(data).toBe(file)
      return `/data/files/cache/resource/${fileName}`
    })
    const importer = new HarmonyFileImporter(
      createVisitor({
        saveFile,
        getFileLength: async () => file.size,
      }),
      { getSimpleId },
    )

    const result = await importer.importFile(file, { fileName: 'a.epub' })

    expect(saveFile).toHaveBeenCalledWith(file, expect.stringMatching(/^[0-9a-f-]+\.epub$/), {
      opfs: true,
      root: 'library',
    })
    expect(result.opfs).toBe(true)
    expect(result.handle).toBe(`/data/files/cache/resource/${saveFile.mock.calls[0][1]}`)
    expect(result.size).toBe(file.size)
  })

  it('keeps a file that is already in the book cache', async () => {
    const saveFile = vi.fn()
    const importer = new HarmonyFileImporter(createVisitor({ saveFile }), { getSimpleId })
    const result = await importer.importFile('/data/files/keepcape/cache/books/already.epub', {
      fileName: 'already.epub',
    })
    expect(saveFile).not.toHaveBeenCalled()
    expect(result.handle).toBe('/data/files/keepcape/cache/books/already.epub')
    expect(result.opfs).toBe(true)
  })

  it('does not keep the picker handle when the private copy cannot be written', async () => {
    const importer = new HarmonyFileImporter(
      createVisitor({
        saveFile: async () => {
          throw new Error('disk full')
        },
      }),
      { getSimpleId },
    )
    const file = new File(['web-book'], 'a.epub')
    await expect(importer.importFile(file)).rejects.toThrow('Unable to access the file')
    expect(getSimpleId).not.toHaveBeenCalled()
  })

  it('does not keep the picker handle when the private copy cannot be read back', async () => {
    const deleteFile = vi.fn(async () => undefined)
    const importer = new HarmonyFileImporter(
      createVisitor({
        getFileLength: async () => 0,
        deleteFile,
      }),
      { getSimpleId },
    )
    const file = new File(['web-book'], 'a.epub')
    await expect(importer.importFile(file)).rejects.toThrow('Unable to access the file')
    expect(getSimpleId).not.toHaveBeenCalled()
    expect(deleteFile).toHaveBeenCalledWith(expect.stringMatching(/\.epub$/))
  })
})
