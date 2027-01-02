import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import type { IFileVisitor } from '@/fileVisitor'
import { isCoverPath } from '@/lib/cachePath'
import { KeepcapeDatabase } from '@/storage/KeepcapeDatabase'
import { WebStorage } from '@/storage/WebStorage'

let dbSeq = 0
const USER = 'user-a'
const COVER = 'data:image/jpeg;base64,/9j/2Q=='

const createVisitor = () => {
  const files = new Map<string, Blob>()
  const visitor = {
    exists: async (file: string) => files.has(file),
    saveFile: async (data: Blob, fileName: string) => {
      files.set(fileName, data)
      return fileName
    },
    readFile: async (file: string) => files.get(file) ?? new Blob(),
    deleteFile: async (filePath: string) => {
      files.delete(filePath)
    },
  } as unknown as IFileVisitor
  return { files, visitor }
}

describe('FileCoverStorage', () => {
  const opened: Array<{ storage: WebStorage; dbName: string }> = []

  const create = () => {
    dbSeq += 1
    const dbName = `file-cover-storage-test-${dbSeq}`
    const storage = new WebStorage({ dbName })
    opened.push({ storage, dbName })
    return { storage, dbName }
  }

  afterEach(async () => {
    const instances = opened.splice(0)
    await Promise.all(instances.map(async ({ storage }) => {
      try {
        await storage.dropDb()
      } catch {
        // ignore
      }
      try {
        await storage.dispose()
      } catch {
        // ignore
      }
    }))
  })

  const readRawCover = async (dbName: string) => {
    const db = new KeepcapeDatabase(dbName)
    const row = await db.covers.get([USER, 'simple-1'])
    db.close()
    return row
  }

  it('stores a local cover path and returns a data URL', async () => {
    const { storage, dbName } = create()
    const { files, visitor } = createVisitor()
    storage.bindFileVisitor(visitor)
    await storage.cover.put(USER, { simpleId: 'simple-1', cover: COVER })

    const raw = await readRawCover(dbName)
    expect(isCoverPath(raw?.cover ?? '')).toBe(true)
    expect(files.size).toBe(1)
    await expect(storage.cover.get(USER, 'simple-1')).resolves.toMatchObject({
      cover: COVER,
    })
  })

  it('migrates a legacy data URL row on get', async () => {
    const { storage, dbName } = create()
    await storage.cover.put(USER, { simpleId: 'simple-1', cover: COVER })
    const { files, visitor } = createVisitor()
    storage.bindFileVisitor(visitor)

    await expect(storage.cover.get(USER, 'simple-1')).resolves.toMatchObject({
      cover: COVER,
    })
    const raw = await readRawCover(dbName)
    expect(isCoverPath(raw?.cover ?? '')).toBe(true)
    expect(files.size).toBe(1)
  })

  it('rewrites a stored cover file that is not an image', async () => {
    const { storage, dbName } = create()
    const { files, visitor } = createVisitor()
    storage.bindFileVisitor(visitor)
    await storage.cover.put(USER, { simpleId: 'simple-1', cover: COVER })
    const raw = await readRawCover(dbName)
    const path = raw?.cover ?? ''
    files.set(path, new Blob([Uint8Array.of(1, 2, 3, 4)]))

    await storage.cover.put(USER, { simpleId: 'simple-1', cover: COVER })
    await expect(storage.cover.get(USER, 'simple-1')).resolves.toMatchObject({
      cover: COVER,
    })
  })

  it('deletes an unreferenced cover file', async () => {
    const { storage } = create()
    const { files, visitor } = createVisitor()
    storage.bindFileVisitor(visitor)
    await storage.cover.put(USER, { simpleId: 'simple-1', cover: COVER })
    expect(files.size).toBe(1)
    await storage.cover.delete(USER, 'simple-1')
    expect(files.size).toBe(0)
  })
})
