import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BookshelfItem, Resource } from '@/bookshelf/types'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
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
  filePath: 'files/ab/abc',
  fileSynced: true,
  size: 250,
  handle: 'opfs://book-7.epub',
  opfs: true,
}

const second: Resource = { ...uploaded, id: 8, simpleId: 'book-8', filePath: 'files/cd/cde', size: 100 }

const setup = (rows: Resource[], onUpdate?: () => void) => {
  const updates: { resource: Resource; from?: string }[] = []
  const settings = new Map<string, unknown>()
  setHostContext({
    account: { getOwnerId: async () => 'user-a', getUser: async () => ({ id: 'user-a' }) },
    owner: { getOwnerId: async () => 'user-a' },
    storage: {
      resource: {
        list: async () => rows,
        getBySimpleId: async (_ownerId: string, simpleId: string) =>
          rows.find((row) => row.simpleId === simpleId),
        update: async (_ownerId: string, resource: Resource, from?: string) => {
          updates.push({ resource, from })
          onUpdate?.()
        },
      },
      kv: {
        get: async (_table: string, key: string) => settings.get(key),
        getAll: async () => settings,
        set: async (_table: string, key: string, value: unknown) => {
          settings.set(key, value)
        },
        delete: async (_table: string, key: string) => {
          settings.delete(key)
        },
      },
    },
    fileVisitor: { readFile: async () => new Blob() },
  } as never)
  const bookshelf = useBookshelfStore()
  bookshelf.resources = rows.map((row) => ({ ...row }) as BookshelfItem)
  return { bookshelf, updates, settings }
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

  it('records the opt-out locally and leaves the path for the next push', async () => {
    const { bookshelf, updates, settings } = setup([uploaded])

    const result = await bookshelf.setResourceAllowSync(shelfPorts(), uploaded, false)

    expect(result).toEqual({ ok: true, freedBytes: 250 })
    expect(settings.get('book-7')).toMatchObject({ sync: { allowSync: false } })
    expect(updates).toHaveLength(1)
    expect(updates[0].from).toBeUndefined()
    expect(updates[0].resource.allowSync).toBeUndefined()
    expect(updates[0].resource).toMatchObject({
      filePath: 'files/ab/abc',
      fileSynced: false,
      handle: 'opfs://book-7.epub',
    })
    expect(bookshelf.resources[0]).toMatchObject({ allowSync: false, fileSynced: false })
  })

  it('keeps the path written by sync when the book is marked to sync again', async () => {
    const local = { ...uploaded }
    delete local.filePath
    const { bookshelf } = setup([local], () => {
      bookshelf.resources = [{ ...bookshelf.resources[0], filePath: 'files/ef/efg' }]
    })
    bookshelf.resources = [{ ...local, allowSync: false } as BookshelfItem]

    await bookshelf.setResourceAllowSync(shelfPorts(), bookshelf.resources[0], true)

    expect(bookshelf.resources[0]?.allowSync).toBe(true)
    expect(bookshelf.resources[0]?.filePath).toBe('files/ef/efg')
  })

  it('opts out every selected book', async () => {
    const { bookshelf, updates } = setup([uploaded, second])
    bookshelf.selectedIds = ['book-7', 'book-8']
    bookshelf.isEditing = true

    const result = await bookshelf.markSelectedAllowSync(shelfPorts(), false)

    expect(result).toEqual({ count: 2, freedBytes: 350, failed: 0 })
    expect(bookshelf.isEditing).toBe(false)
    expect(bookshelf.selectedIds).toEqual([])
    expect(updates.map((item) => item.resource.fileSynced)).toEqual([false, false])
    expect(updates.every((item) => item.from === undefined)).toBe(true)
  })

  it('marks books outside the selected scope for removal', async () => {
    const { bookshelf, updates, settings } = setup([uploaded, second, { id: 9, simpleId: 'book-9' }])
    settings.set('book-8', { simpleId: 'book-8', sync: { allowSync: true } })

    await bookshelf.revokeBooksOutsideSelectedScope(shelfPorts())

    expect(updates).toHaveLength(1)
    expect(updates[0].from).toBeUndefined()
    expect(updates[0].resource).toMatchObject({
      simpleId: 'book-7',
      filePath: 'files/ab/abc',
      fileSynced: false,
    })
  })
})
