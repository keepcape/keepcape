import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import type { Resource } from '@/bookshelf/types'
import { WebStorage } from '@/storage/WebStorage'

let dbSeq = 0

const USER_A = 'user-a'
const USER_B = 'user-b'
const GUEST = ''

const createResource = (overrides: Partial<Resource> = {}): Resource => {
  const simpleId = overrides.simpleId ?? 'simple-1'
  return {
    simpleId,
    from: 'local',
    fileName: 'book.epub',
    extension: '.epub',
    size: 12,
    handle: 'cache/book.epub',
    title: 'book.epub',
    importDate: Date.parse('2026-01-01T00:00:00.000Z'),
    updateDate: Date.parse('2026-01-01T00:00:00.000Z'),
    lastReadDate: Date.parse('2026-01-02T00:00:00.000Z'),
    coverStatus: 'pending',
    coverErrorCount: 0,
    ...overrides,
  }
}

describe('DexieResourceStorage', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `resource-storage-test-${dbSeq}` })
    opened.push(instance)
    return instance
  }

  afterEach(async () => {
    const instances = opened.splice(0)
    await Promise.all(instances.map(async (instance) => {
      try {
        await instance.dropDb()
      } catch {
        // ignore
      }
      try {
        await instance.dispose()
      } catch {
        // ignore
      }
    }))
  })

  it('assigns an auto-increment id on add', async () => {
    const { resource } = create()
    const first = await resource.add(USER_A, createResource({ simpleId: 'a' }))
    const second = await resource.add(USER_A, createResource({ simpleId: 'b' }))
    expect(first.id).toBe(1)
    expect(second.id).toBe(2)
  })

  it('skips insert when simpleId is missing', async () => {
    const { resource } = create()
    const saved = await resource.add(USER_A, createResource({ simpleId: ' ' }))
    expect(saved.id).toBeUndefined()
    await expect(resource.list(USER_A)).resolves.toEqual([])
  })

  it('round-trips a resource through add and get', async () => {
    const { resource } = create()
    const saved = await resource.add(USER_A, createResource())
    await expect(resource.get(USER_A, saved.id!)).resolves.toMatchObject({
      id: saved.id,
      ownerId: USER_A,
      simpleId: 'simple-1',
      fileName: 'book.epub',
    })
  })

  it('looks up by simpleId and resourceId', async () => {
    const { resource } = create()
    await resource.add(USER_A, createResource({ resourceId: 'sha-1' }))
    await expect(resource.getBySimpleId(USER_A, 'simple-1')).resolves.toMatchObject({
      fileName: 'book.epub',
    })
    await expect(resource.getByResourceId(USER_A, 'sha-1')).resolves.toMatchObject({
      simpleId: 'simple-1',
    })
  })

  it('lists resources for the owner newest first', async () => {
    const { resource } = create()
    await resource.add(USER_A, createResource({
      simpleId: 'old',
      importDate: 1,
    }))
    await resource.add(USER_A, createResource({
      simpleId: 'new',
      importDate: 2,
    }))
    await resource.add(USER_B, createResource({
      simpleId: 'other',
      importDate: 3,
    }))
    const items = await resource.list(USER_A)
    expect(items.map((item) => item.simpleId)).toEqual(['new', 'old'])
  })

  it('updates file metadata without changing id', async () => {
    const { resource } = create()
    const saved = await resource.add(USER_A, createResource())
    await resource.update(USER_A, { ...saved, fileName: 'renamed.epub' })
    await expect(resource.get(USER_A, saved.id!)).resolves.toMatchObject({
      id: saved.id,
      fileName: 'renamed.epub',
    })
  })

  it('deletes a resource', async () => {
    const { resource } = create()
    const saved = await resource.add(USER_A, createResource())
    await resource.delete(USER_A, saved.id!)
    await expect(resource.get(USER_A, saved.id!)).resolves.toBeUndefined()
    await expect(resource.list(USER_A)).resolves.toEqual([])
  })

  it('lets a signed-in owner read guest rows', async () => {
    const { resource } = create()
    await resource.add(GUEST, createResource({ simpleId: 'guest' }))
    const found = await resource.getBySimpleId(USER_A, 'guest')
    expect(found).toMatchObject({ ownerId: GUEST, simpleId: 'guest' })
  })

  it('round-trips lastReadDate and cover extract status', async () => {
    const { resource } = create()
    const saved = await resource.add(USER_A, createResource({
      coverStatus: 'failed',
      coverErrorCount: 3,
      lastReadDate: 99,
    }))
    await expect(resource.get(USER_A, saved.id!)).resolves.toMatchObject({
      lastReadDate: 99,
      coverStatus: 'failed',
      coverErrorCount: 3,
    })
  })

  it('round-trips folderId and clears it when uncategorized', async () => {
    const { resource } = create()
    const saved = await resource.add(USER_A, createResource({ folderId: 'folder-1' }))
    await expect(resource.get(USER_A, saved.id!)).resolves.toMatchObject({
      folderId: 'folder-1',
    })
    await resource.update(USER_A, { ...saved, folderId: undefined })
    const reloaded = await resource.get(USER_A, saved.id!)
    expect(reloaded?.folderId).toBeUndefined()
  })

  it('omits empty customFileId so local rows do not collide', async () => {
    const { resource } = create()
    const saved = await resource.add(USER_A, createResource({ customFileId: '' }))
    expect(saved.customFileId).toBeUndefined()
  })
})
