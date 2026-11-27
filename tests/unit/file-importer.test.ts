import { afterEach, describe, expect, it, vi } from 'vitest'
import { FileImporter } from '@/bookshelf/import/FileImporter'
import { NativeFileImporter } from '../../src-capacitor/src/NativeFileImporter'
import { ElectronFileImporter } from '../../src-electron/src/ElectronFileImporter'
import { WebFileImporter } from '@/bookshelf/import/WebFileImporter'
import type { IFileVisitor } from '@/fileVisitor'

const { iosRuntime } = vi.hoisted(() => ({
  iosRuntime: { platform: 'web' },
}))

vi.mock('../../src-capacitor/src/iosLibraryCache', () => ({
  isCapacitorIos: () => iosRuntime.platform === 'ios',
}))

const getSimpleId = vi.fn(async (file: Blob | string) => {
  if (typeof file === 'string') {
    return `simple-${file}`
  }
  return `simple-${await file.text()}`
})

const createSimpleIdProvider = () => ({
  getSimpleId,
})

const supportFilePicker = vi.fn(() => true)
const supportOPFS = vi.fn(() => true)

vi.mock('@/fileVisitor/browserSupport', () => ({
  supportFilePicker: () => supportFilePicker(),
  supportOPFS: () => supportOPFS(),
}))

const createVisitor = (overrides?: Partial<IFileVisitor>) =>
  ({
    readFile: async (handle: string) => new Blob([handle]),
    getFileLength: async () => 12,
    getFileName: async (handle: string) => handle.split('/').pop() ?? handle,
    getCacheDirectory: async () => 'file:///data/user/0/com.keepcape.reader/files/cache/',
    saveFile: async (_data: Blob, fileName: string) => `cache/${fileName}`,
    deleteFile: async () => undefined,
    ...overrides,
  }) as IFileVisitor

describe('WebFileImporter', () => {
  afterEach(() => {
    vi.clearAllMocks()
    supportFilePicker.mockReturnValue(true)
    supportOPFS.mockReturnValue(true)
  })

  it('keeps the original file when the picker is available', async () => {
    const file = new File(['web-book'], 'a.epub')
    const importer = new WebFileImporter(createVisitor(), createSimpleIdProvider())
    const result = await importer.importFile(file)
    expect(result.handle).toBe(file)
    expect(result.opfs).toBe(false)
    expect(result.simpleId).toBe('simple-web-book')
    expect(result.resourceId).toBeUndefined()
  })

  it('keeps a file that is already in the book cache', async () => {
    supportFilePicker.mockReturnValue(false)
    const saveFile = vi.fn(async () => 'books/again.epub')
    const importer = new WebFileImporter(createVisitor({ saveFile }), createSimpleIdProvider())
    const result = await importer.importFile('keepcape/cache/books/already.epub', { fileName: 'already.epub' })
    expect(saveFile).not.toHaveBeenCalled()
    expect(result.handle).toBe('keepcape/cache/books/already.epub')
    expect(result.opfs).toBe(true)
    expect(result.fileName).toBe('already.epub')
  })

  it('copies into OPFS when the file picker is unavailable', async () => {
    supportFilePicker.mockReturnValue(false)
    const saveFile = vi.fn(async () => 'opfs/a.epub')
    const importer = new WebFileImporter(createVisitor({ saveFile }), createSimpleIdProvider())
    const file = new File(['web-book'], 'a.epub')
    const result = await importer.importFile(file, { fileName: 'a.epub' })
    expect(saveFile).toHaveBeenCalledWith(file, expect.stringMatching(/^[0-9a-f-]+\.epub$/i), {
      opfs: true,
      root: 'library',
    })
    const storedName = String(saveFile.mock.calls[0]?.[1])
    expect(storedName.endsWith('.epub')).toBe(true)
    expect(storedName.toLowerCase()).not.toBe('a.epub')
    expect(result.fileName).toBe('a.epub')
    expect(result.handle).toBe('opfs/a.epub')
    expect(result.opfs).toBe(true)
  })
})

describe('FileImporter', () => {
  afterEach(() => {
    vi.clearAllMocks()
  })

  it('hashes the original Electron path without copying', async () => {
    const readFile = vi.fn(async (handle: string) => new Blob([handle]))
    const importer = new FileImporter(createVisitor({ readFile }), createSimpleIdProvider())
    const result = await importer.importFile('/Users/me/a.epub')
    expect(readFile).not.toHaveBeenCalled()
    expect(result.handle).toBe('/Users/me/a.epub')
    expect(result.opfs).toBe(false)
    expect(result.simpleId).toBe('simple-/Users/me/a.epub')
    expect(result.size).toBe(12)
    expect(result.resourceId).toBeUndefined()
  })

  it('throws when the imported file is empty', async () => {
    const importer = new FileImporter(
      createVisitor({
        getFileLength: async () => 0,
      }),
      createSimpleIdProvider(),
    )
    await expect(importer.importFile('/Users/me/empty.epub')).rejects.toThrow(
      'Unable to access the file',
    )
    expect(getSimpleId).not.toHaveBeenCalled()
  })
})

const libraryCopy = (fileName?: string) =>
  `file:///var/mobile/Containers/Data/Application/app/Documents/keepcape/books/uuid/${fileName || 'book'}`

describe('NativeFileImporter', () => {
  afterEach(() => {
    iosRuntime.platform = 'web'
  })

  it('copies an external content URI into the app when asked', async () => {
    const saveFile = vi.fn(async () => 'file:///data/user/0/com.keepcape.reader/files/keepcape/books/uuid/a.epub')
    const importer = new NativeFileImporter(createVisitor({ saveFile }), createSimpleIdProvider())
    const uri = 'content://com.android.providers.downloads.documents/document/msf:12'
    const result = await importer.importFile(uri, { copyIntoApp: true, fileName: 'a.epub' })
    expect(saveFile).toHaveBeenCalledWith(uri, 'a.epub', { opfs: true, root: 'library' })
    expect(result.handle).toBe('file:///data/user/0/com.keepcape.reader/files/keepcape/books/uuid/a.epub')
    expect(result.opfs).toBe(true)
  })

  it('keeps a persistable SAF document URI', async () => {
    const saveFile = vi.fn()
    const importer = new NativeFileImporter(createVisitor({ saveFile }), createSimpleIdProvider())
    const uri = 'content://com.android.providers.downloads.documents/document/msf:12'
    const result = await importer.importFile(uri)
    expect(saveFile).not.toHaveBeenCalled()
    expect(result.handle).toBe(uri)
    expect(result.opfs).toBe(false)
  })

  it('keeps a non-SAF picker content URI instead of copying to cache', async () => {
    const saveFile = vi.fn()
    const importer = new NativeFileImporter(createVisitor({ saveFile }), createSimpleIdProvider())
    const uri = 'content://com.android.fileexplorer.myprovider/external_files/Download/book.epub'
    const result = await importer.importFile(uri)
    expect(saveFile).not.toHaveBeenCalled()
    expect(result.handle).toBe(uri)
    expect(result.opfs).toBe(false)
  })

  it('does not copy a file already in the app cache', async () => {
    const saveFile = vi.fn()
    const path = 'file:///data/user/0/com.keepcape.reader/files/cache/open-file-imports/a.epub'
    const importer = new NativeFileImporter(createVisitor({ saveFile }), createSimpleIdProvider())
    const result = await importer.importFile(path)
    expect(saveFile).not.toHaveBeenCalled()
    expect(result.opfs).toBe(true)
    expect(result.handle).toBe(path)
  })

  it('copies an iOS tmp file once into keepcape/books', async () => {
    const source = 'file:///private/var/mobile/tmp/share.epub'
    const saveFile = vi.fn(async (_data: unknown, fileName: string) => libraryCopy(fileName))
    const deleteFile = vi.fn(async () => undefined)
    const importer = new NativeFileImporter(
      createVisitor({ saveFile, deleteFile }),
      createSimpleIdProvider(),
    )
    const result = await importer.importFile(source)
    expect(saveFile).toHaveBeenCalledWith(source, 'share.epub', { opfs: true, root: 'library' })
    expect(deleteFile).toHaveBeenCalledWith(source)
    expect(result.handle).toBe(libraryCopy('share.epub'))
    expect(result.opfs).toBe(true)
  })

  it('copies an iOS Inbox file once into keepcape/books', async () => {
    const source = 'file:///var/mobile/Containers/Data/Application/app/Documents/Inbox/book.epub'
    const saveFile = vi.fn(async (_data: unknown, fileName: string) => libraryCopy(fileName))
    const deleteFile = vi.fn(async () => undefined)
    const importer = new NativeFileImporter(
      createVisitor({ saveFile, deleteFile }),
      createSimpleIdProvider(),
    )
    const result = await importer.importFile(source)
    expect(saveFile).toHaveBeenCalledWith(source, 'book.epub', { opfs: true, root: 'library' })
    expect(deleteFile).toHaveBeenCalledWith(source)
    expect(String(result.handle)).toContain('/keepcape/books/')
    expect(String(result.handle)).not.toContain('/files/')
    expect(result.opfs).toBe(true)
  })

  it('copies an iOS Library/Caches file into keepcape/books and removes the cache copy', async () => {
    const source = 'file:///var/mobile/Containers/Data/Application/app/Library/Caches/uuid/book.epub'
    const saveFile = vi.fn(async (_data: unknown, fileName: string) => libraryCopy(fileName))
    const deleteFile = vi.fn(async () => undefined)
    const importer = new NativeFileImporter(
      createVisitor({ saveFile, deleteFile }),
      createSimpleIdProvider(),
    )
    const result = await importer.importFile(source)
    expect(saveFile).toHaveBeenCalledWith(source, 'book.epub', { opfs: true, root: 'library' })
    expect(deleteFile).toHaveBeenCalledWith(source)
    expect(String(result.handle)).toContain('/keepcape/books/')
    expect(result.opfs).toBe(true)
  })

  it('copies an iOS Library/Caches file when adding to the shelf and keeps the open copy', async () => {
    const source = 'file:///var/mobile/Containers/Data/Application/app/Library/Caches/uuid/book.epub'
    const saveFile = vi.fn(async (_data: unknown, fileName: string) => libraryCopy(fileName))
    const deleteFile = vi.fn(async () => undefined)
    const importer = new NativeFileImporter(
      createVisitor({ saveFile, deleteFile }),
      createSimpleIdProvider(),
    )
    const result = await importer.importFile(source, { copyIntoApp: true, fileName: 'book.epub' })
    expect(saveFile).toHaveBeenCalledWith(source, 'book.epub', { opfs: true, root: 'library' })
    expect(deleteFile).not.toHaveBeenCalled()
    expect(String(result.handle)).toContain('/keepcape/books/')
    expect(result.opfs).toBe(true)
  })

  it('keeps an iOS keepcape/books file without copying it again', async () => {
    const source = 'file:///var/mobile/Containers/Data/Application/app/Documents/keepcape/books/uuid/book.epub'
    const saveFile = vi.fn()
    const deleteFile = vi.fn(async () => undefined)
    const importer = new NativeFileImporter(
      createVisitor({ saveFile, deleteFile }),
      createSimpleIdProvider(),
    )
    const result = await importer.importFile(source)
    expect(saveFile).not.toHaveBeenCalled()
    expect(deleteFile).not.toHaveBeenCalled()
    expect(result.handle).toBe(source)
    expect(result.opfs).toBe(true)
  })

  it('keeps a file already in the iOS app cache directory', async () => {
    iosRuntime.platform = 'ios'
    const cache = 'file:///var/mobile/Containers/Data/Application/app/Documents/keepcape/cache/'
    const source = `${cache}books/downloaded.epub`
    const saveFile = vi.fn()
    const importer = new NativeFileImporter(
      createVisitor({
        saveFile,
        getCacheDirectory: async () => cache,
      }),
      createSimpleIdProvider(),
    )
    const result = await importer.importFile(source)
    expect(saveFile).not.toHaveBeenCalled()
    expect(result.handle).toBe(source)
    expect(result.opfs).toBe(true)
  })

  it('copies an iOS file the user placed in Documents', async () => {
    iosRuntime.platform = 'ios'
    const source = 'file:///var/mobile/Containers/Data/Application/app/Documents/book.epub'
    const saveFile = vi.fn(async (_data: unknown, fileName: string) => libraryCopy(fileName))
    const deleteFile = vi.fn(async () => undefined)
    const importer = new NativeFileImporter(
      createVisitor({ saveFile, deleteFile }),
      createSimpleIdProvider(),
    )
    const result = await importer.importFile(source)
    expect(saveFile).toHaveBeenCalledWith(source, 'book.epub', { opfs: true, root: 'library' })
    expect(deleteFile).not.toHaveBeenCalled()
    expect(String(result.handle)).toContain('/keepcape/books/')
    expect(result.opfs).toBe(true)
    expect(result.handle).not.toBe(source)
  })

  it('keeps the iOS temp file when the library copy is not saved', async () => {
    const source = 'file:///private/var/mobile/tmp/share.epub'
    const saveFile = vi.fn(async () => '')
    const deleteFile = vi.fn(async () => undefined)
    const importer = new NativeFileImporter(
      createVisitor({ saveFile, deleteFile }),
      createSimpleIdProvider(),
    )
    const result = await importer.importFile(source)
    expect(deleteFile).not.toHaveBeenCalled()
    expect(result.handle).toBe(source)
    expect(result.opfs).toBe(false)
  })

  it('copies an iOS file outside the app container once into keepcape/books', async () => {
    iosRuntime.platform = 'ios'
    const source = 'file:///private/var/mobile/Library/Mobile Documents/iCloud/book.epub'
    const saveFile = vi.fn(async (_data: unknown, fileName: string) => libraryCopy(fileName))
    const deleteFile = vi.fn(async () => undefined)
    const importer = new NativeFileImporter(
      createVisitor({ saveFile, deleteFile }),
      createSimpleIdProvider(),
    )
    const result = await importer.importFile(source)
    expect(saveFile).toHaveBeenCalledWith(source, 'book.epub', { opfs: true, root: 'library' })
    expect(deleteFile).not.toHaveBeenCalled()
    expect(String(result.handle)).toContain('/keepcape/books/')
    expect(result.opfs).toBe(true)
  })
})

describe('ElectronFileImporter', () => {
  it('keeps the original path until the user asks for a private copy', async () => {
    const saveFile = vi.fn()
    const importer = new ElectronFileImporter(createVisitor({ saveFile }), createSimpleIdProvider())
    const result = await importer.importFile('/Users/me/a.epub')
    expect(saveFile).not.toHaveBeenCalled()
    expect(result.handle).toBe('/Users/me/a.epub')
    expect(result.opfs).toBe(false)
  })

  it('copies into the app cache when asked', async () => {
    const saveFile = vi.fn(async () => '/Users/me/Library/Application Support/keepcape/cache/resource/uuid.epub')
    const importer = new ElectronFileImporter(createVisitor({ saveFile }), createSimpleIdProvider())
    const result = await importer.importFile('/Users/me/a.epub', {
      copyIntoApp: true,
      fileName: 'a.epub',
    })
    expect(saveFile).toHaveBeenCalledWith(expect.any(Blob), expect.stringMatching(/^[0-9a-f-]+\.epub$/i), {
      opfs: true,
      root: 'library',
    })
    expect(result.opfs).toBe(true)
    expect(result.handle).toContain('uuid.epub')
    expect(result.fileName).toBe('a.epub')
  })
})
