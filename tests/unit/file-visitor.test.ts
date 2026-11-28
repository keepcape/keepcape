import type { IKVStorage } from '@/storage/IKVStorage'
import type { HttpClientOptions, IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetOpfsSupportCache } from '@/fileVisitor/browserSupport'
import {
  CACHE_FOLDER_KEY,
  FILE_HANDLE_TABLE,
  OPFSWorker,
  WebFileVisitor,
  sanitizeFileName,
  type IOPFSWorker,
} from '@/fileVisitor'
import { SETTINGS_TABLE } from '@/settings/types'

class MemoryStorage implements IKVStorage {
  private readonly tables = new Map<string, Map<string, unknown>>()

  get dbName() {
    return 'memory'
  }

  private table(name: string) {
    let current = this.tables.get(name)
    if (!current) {
      current = new Map()
      this.tables.set(name, current)
    }
    return current
  }

  async get<T>(tableName: string, key: string) {
    return this.table(tableName).get(key) as T
  }

  async find<T>() {
    return undefined as T
  }

  async filter<T>() {
    return [] as T[]
  }

  async getAll<T>(tableName: string) {
    return new Map(this.table(tableName)) as Map<string, T>
  }

  async set<T>(tableName: string, key: string, content: T) {
    this.table(tableName).set(key, content)
  }

  async count(tableName: string) {
    return this.table(tableName).size
  }

  async delete(tableName: string, key: string) {
    this.table(tableName).delete(key)
  }

  async dropDb() {
    this.tables.clear()
  }

  async dropTable(tableName: string) {
    this.tables.delete(tableName)
  }

  async getTableNames() {
    return [...this.tables.keys()]
  }

  async dispose() {}
}

class MockWorker {
  onerror: ((e: ErrorEvent) => void) | null = null
  onmessageerror: ((e: MessageEvent) => void) | null = null
  posted: Record<string, unknown>[] = []
  nextState: 'SUCCESS' | 'FAIL' | 'ERROR' = 'SUCCESS'
  readFileResult: unknown = new File([new Uint8Array([1, 2])], 'a.epub', { type: 'text/plain' })
  bytePayload = new Uint8Array([1, 2, 3, 4]).buffer
  private readonly listeners = new Set<(e: MessageEvent) => void>()

  addEventListener(type: string, listener: EventListener) {
    if (type === 'message') {
      this.listeners.add(listener as (e: MessageEvent) => void)
    }
  }

  removeEventListener(type: string, listener: EventListener) {
    this.listeners.delete(listener as (e: MessageEvent) => void)
  }

  postMessage(payload: Record<string, unknown>) {
    this.posted.push(payload)
    const eventId = payload.eventId
    const action = payload.action
    queueMicrotask(() => {
      const data: Record<string, unknown> = {
        eventId,
        action,
        state: this.nextState,
      }
      if (this.nextState === 'SUCCESS') {
        if (action === 'saveFile') {
          data.filePath = payload.filePath
        }
        if (action === 'readFile') {
          data.file = this.readFileResult
        }
        if (action === 'readFileBytes') {
          data.data = this.bytePayload.slice(0)
          data.fileName = 'a.epub'
          data.mimetype = 'application/epub+zip'
          data.lastModified = 20
        }
        if (action === 'readFileChunk') {
          const offset = Number(payload.offset)
          const length = Number(payload.length)
          data.data = this.bytePayload.slice(offset, offset + length)
        }
        if (action === 'fileExists') {
          data.exists = true
        }
        if (action === 'getFileSize' || action === 'getDirectorySize') {
          data.size = 42
        }
        if (action === 'listFiles') {
          data.files = ['cache/a.epub']
        }
      } else {
        data.error = 'failed'
      }
      for (const listener of this.listeners) {
        listener({ data } as MessageEvent)
      }
    })
  }

  terminate() {}
}

const createMockOpfsWorker = (): IOPFSWorker & {
  saved: Array<{ filePath: string; mimetype: string; byteLength: number }>
} => {
  const files = new Map<string, { blob: Blob; size: number }>()
  const saved: Array<{ filePath: string; mimetype: string; byteLength: number }> = []
  return {
    saved,
    saveFile: async (filePath, data, mimetype) => {
      saved.push({ filePath, mimetype, byteLength: data.byteLength })
      files.set(filePath, { blob: new Blob([data], { type: mimetype }), size: data.byteLength })
      return { filePath }
    },
    readFile: async (filePath) => {
      const stored = files.get(filePath)
      const name = filePath.split('/').pop() || 'book'
      return new File([stored?.blob ?? new Blob()], name, { type: stored?.blob.type })
    },
    deleteFile: async (filePath) => {
      files.delete(filePath)
    },
    moveFile: async (fromPath, toPath) => {
      const file = files.get(fromPath)
      if (!file) {
        throw new Error('missing file')
      }
      files.set(toPath, file)
      files.delete(fromPath)
      return { filePath: toPath }
    },
    fileExists: async (filePath) => files.has(filePath),
    getFileSize: async (filePath) => files.get(filePath)?.size ?? 0,
    listFiles: async (dirPath) =>
      [...files.keys()].filter((path) => !dirPath || path === dirPath || path.startsWith(`${dirPath}/`)),
    deleteDirectory: async () => {
      files.clear()
    },
    getDirectorySize: async () => [...files.values()].reduce((sum, file) => sum + file.size, 0),
    writeAt: async (filePath, position, data) => {
      const current = files.get(filePath)
      const size = Math.max(position + data.byteLength, current?.size ?? 0)
      const merged = new Uint8Array(size)
      if (current) {
        merged.set(new Uint8Array(await current.blob.arrayBuffer()))
      }
      merged.set(new Uint8Array(data), position)
      files.set(filePath, { blob: new Blob([merged]), size })
    },
    readFileChunk: async (filePath, offset, length) => {
      const stored = files.get(filePath)
      const bytes = new Uint8Array(await (stored?.blob ?? new Blob()).arrayBuffer())
      return bytes.subarray(offset, offset + length)
    },
    dispose: async () => {},
  }
}

const createMockHttpClient = (blob = new Blob(['remote'], { type: 'application/epub+zip' })): IHttpClient => ({
  get: async (_url: string, _options?: HttpClientOptions) => blob,
  post: async () => ({}),
  getConfig: async (_urls, defaultValue) => defaultValue,
})

const enableOpfs = () => {
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value: { getDirectory: async () => ({}) },
  })
  resetOpfsSupportCache()
}

const disableOpfs = () => {
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value: {},
  })
  resetOpfsSupportCache()
}

describe('sanitizeFileName', () => {
  it('replaces illegal characters and whitespace', () => {
    expect(sanitizeFileName('my book?.epub')).toBe('my_book_.epub')
    expect(sanitizeFileName('a<>:"/\\|?*b')).toBe('a_________b')
  })
})

describe('OPFSWorker', () => {
  it('resolves save/read/exists through the worker callback map', async () => {
    const worker = new MockWorker()
    const opfs = new OPFSWorker(worker as unknown as Worker)
    const buffer = new ArrayBuffer(4)

    await expect(opfs.saveFile('cache/a.epub', buffer, 'application/epub+zip')).resolves.toEqual({
      filePath: 'cache/a.epub',
    })
    expect(worker.posted[0].action).toBe('saveFile')
    expect(worker.posted[0].filePath).toBe('cache/a.epub')

    const blob = await opfs.readFile('cache/a.epub')
    expect(blob).toBeInstanceOf(File)
    expect(blob.type).toBe('text/plain')
    expect((await blob.arrayBuffer()).byteLength).toBe(2)
    expect(worker.posted.at(-1)?.action).toBe('readFile')
    expect(worker.posted.at(-1)?.fileData).toBeUndefined()

    await expect(opfs.fileExists('cache/a.epub')).resolves.toBe(true)
    await expect(opfs.getFileSize('cache/a.epub')).resolves.toBe(42)
    await expect(opfs.listFiles('cache')).resolves.toEqual(['cache/a.epub'])
    await expect(opfs.getDirectorySize('cache')).resolves.toBe(42)

    await opfs.dispose()
  })

  it('rejects when the worker reports an error', async () => {
    const worker = new MockWorker()
    worker.nextState = 'ERROR'
    const opfs = new OPFSWorker(worker as unknown as Worker)
    await expect(opfs.fileExists('missing.epub')).rejects.toMatchObject({ state: 'ERROR' })
    await opfs.dispose()
  })

  it('keeps a readable file and does not request a byte copy', async () => {
    const worker = new MockWorker()
    const opfs = new OPFSWorker(worker as unknown as Worker)
    const blob = await opfs.readFile('cache/a.epub')
    expect(worker.posted.map((message) => message.action)).toEqual(['readFile'])
    expect(blob).toBeInstanceOf(File)
    expect(blob.size).toBe(2)
    await opfs.dispose()
  })

  it('copies bytes when the worker file is empty', async () => {
    const worker = new MockWorker()
    worker.readFileResult = new File([], 'a.epub')
    const opfs = new OPFSWorker(worker as unknown as Worker)
    const blob = await opfs.readFile('keepcape/books/a.epub')
    expect(worker.posted.map((message) => message.action)).toEqual(['readFile', 'readFileBytes'])
    expect(blob).toBeInstanceOf(File)
    expect(blob.size).toBe(4)
    expect(blob.type).toBe('application/epub+zip')
    expect(new Uint8Array(await blob.arrayBuffer())).toEqual(new Uint8Array([1, 2, 3, 4]))
    await opfs.dispose()
  })

  it('copies bytes when the worker result is not a file', async () => {
    const worker = new MockWorker()
    worker.readFileResult = { size: 12 }
    const opfs = new OPFSWorker(worker as unknown as Worker)
    const blob = await opfs.readFile('keepcape/books/a.epub')
    expect(worker.posted.map((message) => message.action)).toEqual(['readFile', 'readFileBytes'])
    expect(await blob.text()).toBeTruthy()
    await opfs.dispose()
  })

  it('asks the worker for one range', async () => {
    const worker = new MockWorker()
    const opfs = new OPFSWorker(worker as unknown as Worker)
    const chunk = await opfs.readFileChunk('keepcape/books/a.epub', 1, 2)
    expect(worker.posted[0]).toMatchObject({
      action: 'readFileChunk',
      filePath: 'keepcape/books/a.epub',
      offset: 1,
      length: 2,
    })
    expect(Array.from(chunk)).toEqual([2, 3])
    await opfs.dispose()
  })
})

describe('WebFileVisitor', () => {
  beforeEach(() => {
    disableOpfs()
  })

  it('reports file system support from OPFS availability', () => {
    const visitor = new WebFileVisitor(createMockHttpClient(), new MemoryStorage(), createMockOpfsWorker())
    expect(visitor.supportFileSystem()).toBe(false)
    enableOpfs()
    expect(visitor.supportFileSystem()).toBe(true)
  })

  afterEach(() => {
    resetOpfsSupportCache()
    delete (globalThis as { showOpenFilePicker?: unknown }).showOpenFilePicker
    vi.restoreAllMocks()
  })

  it('reads IndexedDB handles before falling back to OPFS', async () => {
    const storage = new MemoryStorage()
    const opfs = createMockOpfsWorker()
    const handle = {
      getFile: async () => new File(['from-idb'], 'book.epub', { type: 'application/epub+zip' }),
    }
    await storage.set(FILE_HANDLE_TABLE, 'book.epub', handle)

    const visitor = new WebFileVisitor(createMockHttpClient(), storage, opfs)
    const blob = await visitor.readFile('book.epub')
    expect(blob).toBeInstanceOf(File)
    expect(await blob.text()).toBe('from-idb')
    expect(await visitor.exists('book.epub')).toBe(true)
    expect(await visitor.getFileLength('book.epub')).toBe('from-idb'.length)
  })

  it('falls back to OPFS for string paths missing from IndexedDB', async () => {
    enableOpfs()
    const storage = new MemoryStorage()
    const opfs = createMockOpfsWorker()
    const payload = new TextEncoder().encode('opfs-bytes')
    await opfs.saveFile('cache/book.epub', payload.buffer, 'application/epub+zip')

    const visitor = new WebFileVisitor(createMockHttpClient(), storage, opfs, { cacheFolder: '' })
    expect(await visitor.exists('cache/book.epub')).toBe(true)
    expect(await visitor.getFileLength('cache/book.epub')).toBe(payload.byteLength)
    const opened = await visitor.readFile('cache/book.epub')
    expect(opened).toBeInstanceOf(File)
    expect(await opened.text()).toBe('opfs-bytes')
    expect(await visitor.getDirectorySize('cache')).toBe(payload.byteLength)
    expect(await visitor.checkContainFiles('cache', ['.epub'])).toBe(true)
    expect(await visitor.getFileCount('cache', false, ['.epub'])).toBe(1)
  })

  it('reads one OPFS range without calling readFile', async () => {
    enableOpfs()
    const opfs = createMockOpfsWorker()
    const payload = Uint8Array.of(1, 2, 3, 4)
    await opfs.saveFile('keepcape/books/a.epub', payload.buffer, 'application/epub+zip')
    const readFile = vi.spyOn(opfs, 'readFile')
    const visitor = new WebFileVisitor(createMockHttpClient(), new MemoryStorage(), opfs)
    const chunk = await visitor.readFileChunk('keepcape/books/a.epub', 1, 2)
    expect(Array.from(chunk)).toEqual([2, 3])
    expect(readFile).not.toHaveBeenCalled()
  })

  it('saves blobs to OPFS when requested', async () => {
    enableOpfs()
    const storage = new MemoryStorage()
    const opfs = createMockOpfsWorker()
    const visitor = new WebFileVisitor(createMockHttpClient(), storage, opfs)
    const blob = new Blob(['hello'], { type: 'text/plain' })
    const path = await visitor.saveFile(blob, 'notes.txt', { opfs: true })
    expect(path).toBe('keepcape/cache/notes.txt')
    expect(opfs.saved).toHaveLength(1)
    expect(opfs.saved[0].filePath).toBe('keepcape/cache/notes.txt')
    expect(opfs.saved[0].byteLength).toBe(5)
  })

  it('returns empty path when OPFS save is requested but unsupported', async () => {
    const visitor = new WebFileVisitor(createMockHttpClient(), new MemoryStorage(), createMockOpfsWorker())
    const path = await visitor.saveFile(new Blob(['x']), 'notes.txt', { opfs: true })
    expect(path).toBe('')
  })

  it('downloads a blob when OPFS is not requested', async () => {
    const clicks: string[] = []
    const originalCreate = document.createElement.bind(document)
    vi.spyOn(document, 'createElement').mockImplementation((tagName: string) => {
      const element = originalCreate(tagName)
      if (tagName === 'a') {
        element.click = () => {
          clicks.push((element as HTMLAnchorElement).download)
        }
      }
      return element
    })

    const visitor = new WebFileVisitor(createMockHttpClient(), new MemoryStorage(), createMockOpfsWorker())
    const saved = await visitor.saveFile(new Blob(['hello']), 'My Notes.txt')
    expect(saved).toBe('My Notes.txt')
    expect(clicks).toEqual(['My_Notes.txt'])
  })

  it('persists cache folder through IKVStorage', async () => {
    const storage = new MemoryStorage()
    const visitor = new WebFileVisitor(createMockHttpClient(), storage, createMockOpfsWorker(), {
      cacheFolder: 'cache',
    })
    expect(await visitor.getCacheDirectory()).toBe('cache')
    await visitor.setCacheDirectory('tmp')
    expect(await visitor.getCacheDirectory()).toBe('tmp')
    expect(await storage.get(SETTINGS_TABLE, CACHE_FOLDER_KEY)).toBe('tmp')

    const next = new WebFileVisitor(createMockHttpClient(), storage, createMockOpfsWorker())
    expect(await next.getCacheDirectory()).toBe('tmp')
  })

  it('downloads a remote file into OPFS', async () => {
    enableOpfs()
    const blob = new Blob(['remote-book'], { type: 'application/epub+zip' })
    const httpClient = createMockHttpClient(blob)
    const opfs = createMockOpfsWorker()
    const visitor = new WebFileVisitor(httpClient, new MemoryStorage(), opfs)
    const result = await visitor.downloadFile('https://example.com/a.epub', 'books/a.epub')
    expect(result.filePath).toBe('keepcape/cache/books/a.epub')
    expect(result.data).toBe(blob)
    expect(opfs.saved[0].filePath).toBe('keepcape/cache/books/a.epub.part')
    expect(await opfs.fileExists('keepcape/cache/books/a.epub')).toBe(true)
    expect(await opfs.fileExists('keepcape/cache/books/a.epub.part')).toBe(false)
  })

  it('returns the url when downloading without OPFS', async () => {
    const visitor = new WebFileVisitor(createMockHttpClient(), new MemoryStorage(), createMockOpfsWorker())
    const result = await visitor.downloadFile('https://example.com/a.epub', 'cache/a.epub')
    expect(result).toEqual({ filePath: 'https://example.com/a.epub' })
  })

  it('returns the file name from a string path', async () => {
    const visitor = new WebFileVisitor(createMockHttpClient(), new MemoryStorage(), createMockOpfsWorker())
    expect(await visitor.getFileName('folder/book.epub')).toBe('book.epub')
  })

  it('deletes IndexedDB file records', async () => {
    const storage = new MemoryStorage()
    await storage.set(FILE_HANDLE_TABLE, 'a.epub', { name: 'a.epub' })
    const visitor = new WebFileVisitor(createMockHttpClient(), storage, createMockOpfsWorker())
    await visitor.deleteFiles(['a.epub'])
    expect(await storage.get(FILE_HANDLE_TABLE, 'a.epub')).toBeUndefined()
  })

  it('deletes OPFS files by path', async () => {
    enableOpfs()
    const opfs = createMockOpfsWorker()
    const visitor = new WebFileVisitor(createMockHttpClient(), new MemoryStorage(), opfs)
    await visitor.saveFile(new Blob(['font']), 'fonts/imported/a.ttf', { opfs: true })
    expect(await opfs.fileExists('keepcape/cache/fonts/imported/a.ttf')).toBe(true)
    await visitor.deleteFile('fonts/imported/a.ttf')
    expect(await opfs.fileExists('keepcape/cache/fonts/imported/a.ttf')).toBe(false)
  })

  it('falls back to an input picker when showOpenFilePicker is unavailable', async () => {
    const visitor = new WebFileVisitor(createMockHttpClient(), new MemoryStorage(), createMockOpfsWorker())
    const pending = visitor.chooseFiles(['.epub', '.pdf'], true)
    const input = document.body.querySelector('input[type="file"]') as HTMLInputElement | null
    expect(input).toBeTruthy()
    expect(input?.accept).toBe('.epub,.pdf')
    expect(input?.multiple).toBe(true)
    const file = new File(['book'], 'firefox.epub', { type: 'application/epub+zip' })
    Object.defineProperty(input, 'files', { value: [file], configurable: true })
    input?.dispatchEvent(new Event('change'))
    await expect(pending).resolves.toEqual([file])
    expect(await visitor.getFileName(file)).toBe('firefox.epub')
    expect(await visitor.getFileLength(file)).toBe(4)
    expect(await visitor.exists(file)).toBe(true)
    expect(await (await visitor.readFile(file)).text()).toBe('book')
  })

  it('uses showOpenFilePicker when the File System Access API is available', async () => {
    const handle = { kind: 'file', name: 'chrome.epub' }
    const showOpenFilePicker = vi.fn(async () => [handle])
    ;(globalThis as { showOpenFilePicker?: typeof showOpenFilePicker }).showOpenFilePicker =
      showOpenFilePicker
    const visitor = new WebFileVisitor(createMockHttpClient(), new MemoryStorage(), createMockOpfsWorker())
    await expect(visitor.chooseFiles(['.epub'], false)).resolves.toEqual([handle])
    expect(showOpenFilePicker).toHaveBeenCalled()
  })
})
