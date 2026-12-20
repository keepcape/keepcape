import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookshelfItem, Resource } from '@/bookshelf/types'
import { useBookshelfStore } from '@/bookshelf/useBookshelfStore'
import { getHostContext, setHostContext } from '@/hostContext'
import type { IBookshelfPorts } from '@/bookshelf/IBookshelfPorts'

const shelfPorts = () => getHostContext() as unknown as IBookshelfPorts

const memoryLocalStorage = () => {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
  }
}

const uploaded: Resource = {
  id: 7,
  simpleId: 'book-7',
  from: 'local',
  fileName: 'book-7.epub',
  remoteResourceId: 'oss-9',
  size: 250,
  handle: 'opfs://book-7.epub',
  opfs: true,
}

describe('setResourceAllowSync', () => {
  afterEach(() => {
    setHostContext(undefined as never)
    vi.unstubAllGlobals()
  })

  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryLocalStorage())
    setActivePinia(createPinia())
  })

  it('revokes the official file then keeps the local book and notes fields', async () => {
    const updates: Resource[] = []
    const updateOrigins: Array<string | undefined> = []
    const revokeContent = vi.fn(async () => ({
      success: true,
      data: { currentFileLength: 10 },
    }))
    setHostContext({
      account: {
        getOwnerId: async () => 'user-a',
        getUser: async () => ({ id: 'user-a', currentFileLength: 260, maxFileLength: 1000 }),
        saveUser: async () => undefined,
        refreshUser: async () => undefined,
      },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => uploaded,
          update: async (_ownerId: string, resource: Resource, from?: string) => {
            updates.push(resource)
            updateOrigins.push(from)
          },
        },
      },
      objectBackend: { kind: 'official', revokeContent },
      cloudSynchronizer: {
        revokeOfficialFiles: async (resources: readonly { remoteResourceId?: string }[]) => {
          const ids = [...new Set(resources.map((item) => item.remoteResourceId?.trim()).filter(Boolean))]
          if (ids.length === 0) {
            return
          }
          const result = await revokeContent(ids.join(','))
          if (!result.success) {
            throw new Error(result.description || 'Failed to remove the cloud file')
          }
        },
      },
      fileVisitor: { readFile: async () => new Blob() },
    } as never)
    const bookshelf = useBookshelfStore()
    bookshelf.resources = [{ ...uploaded } as BookshelfItem]

    const result = await bookshelf.setResourceAllowSync(shelfPorts(), uploaded, false)

    expect(result).toEqual({ ok: true, freedBytes: 250 })
    expect(revokeContent).toHaveBeenCalledWith('oss-9')
    expect(updates[0]?.allowSync).toBeUndefined()
    expect(updates[0]?.remoteResourceId).toBeUndefined()
    expect(updates[0]?.fileSynced).toBe(false)
    expect(updates[0]?.revokedRemoteResourceId).toBeUndefined()
    expect(updateOrigins[0]).toBe('server')
    expect(updates[0]?.handle).toBe('opfs://book-7.epub')
    expect(bookshelf.resources[0]?.remoteResourceId).toBeUndefined()
    expect(bookshelf.resources[0]?.allowSync).toBe(false)
  })

  it('keeps the cloud id written by sync when the book is marked to sync again', async () => {
    const local = { ...uploaded }
    delete local.remoteResourceId
    let bookshelf: ReturnType<typeof useBookshelfStore>
    setHostContext({
      account: {
        getOwnerId: async () => 'user-a',
        getUser: async () => ({ id: 'user-a' }),
        saveUser: async () => undefined,
        refreshUser: async () => undefined,
      },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => local,
          update: async () => {
            const current = bookshelf.resources[0]
            if (!current) {
              return
            }
            bookshelf.resources = [{ ...current, remoteResourceId: 'oss-new' }]
          },
        },
      },
      objectBackend: { kind: 'official' },
      cloudSynchronizer: {
        revokeOfficialFiles: async () => undefined,
      },
      fileVisitor: { readFile: async () => new Blob() },
    } as never)
    bookshelf = useBookshelfStore()
    bookshelf.resources = [{ ...local, allowSync: false } as BookshelfItem]

    await bookshelf.setResourceAllowSync(shelfPorts(), bookshelf.resources[0], true)

    expect(bookshelf.resources[0]?.allowSync).toBe(true)
    expect(bookshelf.resources[0]?.remoteResourceId).toBe('oss-new')
  })

  it('leaves allowSync unchanged when revoke fails', async () => {
    const update = vi.fn()
    setHostContext({
      account: {
        getOwnerId: async () => 'user-a',
        getUser: async () => ({ id: 'user-a' }),
        saveUser: async () => undefined,
        refreshUser: async () => undefined,
      },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async () => uploaded,
          update,
        },
      },
      objectBackend: {
        kind: 'official',
        revokeContent: async () => ({ success: false, description: 'busy' }),
      },
      cloudSynchronizer: {
        revokeOfficialFiles: async () => {
          throw new Error('busy')
        },
      },
      fileVisitor: { readFile: async () => new Blob() },
    } as never)
    const bookshelf = useBookshelfStore()
    bookshelf.resources = [{ ...uploaded } as BookshelfItem]

    const result = await bookshelf.setResourceAllowSync(shelfPorts(), uploaded, false)

    expect(result).toEqual({ ok: false, freedBytes: 0 })
    expect(update).not.toHaveBeenCalled()
    expect(bookshelf.resources[0]?.allowSync).toBeUndefined()
    expect(bookshelf.resources[0]?.remoteResourceId).toBe('oss-9')
  })

  it('revokes selected official files in one request', async () => {
    const second: Resource = {
      ...uploaded,
      id: 8,
      simpleId: 'book-8',
      remoteResourceId: 'oss-10',
      size: 100,
    }
    const updates: Resource[] = []
    const revokeContent = vi.fn(async () => ({
      success: true,
      data: { currentFileLength: 10 },
    }))
    setHostContext({
      account: {
        getOwnerId: async () => 'user-a',
        getUser: async () => ({ id: 'user-a', currentFileLength: 360, maxFileLength: 1000 }),
        saveUser: async () => undefined,
        refreshUser: async () => undefined,
      },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          getBySimpleId: async (_ownerId: string, simpleId: string) =>
            simpleId === 'book-8' ? second : uploaded,
          update: async (_ownerId: string, resource: Resource) => {
            updates.push(resource)
          },
        },
      },
      objectBackend: { kind: 'official', revokeContent },
      cloudSynchronizer: {
        revokeOfficialFiles: async (resources: readonly { remoteResourceId?: string }[]) => {
          const ids = [...new Set(resources.map((item) => item.remoteResourceId?.trim()).filter(Boolean))]
          if (ids.length === 0) {
            return
          }
          const result = await revokeContent(ids.join(','))
          if (!result.success) {
            throw new Error(result.description || 'Failed to remove the cloud file')
          }
        },
      },
      fileVisitor: { readFile: async () => new Blob() },
    } as never)
    const bookshelf = useBookshelfStore()
    bookshelf.resources = [uploaded, second] as BookshelfItem[]
    bookshelf.selectedIds = ['book-7', 'book-8']
    bookshelf.isEditing = true

    const result = await bookshelf.markSelectedAllowSync(shelfPorts(), false)

    expect(result).toEqual({ count: 2, freedBytes: 350, failed: 0 })
    expect(bookshelf.isEditing).toBe(false)
    expect(bookshelf.selectedIds).toEqual([])
    expect(revokeContent).toHaveBeenCalledTimes(1)
    expect(revokeContent).toHaveBeenCalledWith('oss-9,oss-10')
    expect(updates).toHaveLength(2)
  })
})
