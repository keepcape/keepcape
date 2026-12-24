import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ALL_FOLDER_ID, UNCATEGORIZED_FOLDER_ID, type BookshelfItem } from '@/bookshelf/types'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { getHostContext, setHostContext } from '@/hostContext'
import { setCurrentUser } from '../testUserSession'
import type { User } from '@/user/types'
import type { IBookshelfPorts } from '@/bookshelf/IBookshelfPorts'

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

const book = (overrides: Partial<BookshelfItem>): BookshelfItem => ({
  from: 'local',
  fileName: `${overrides.simpleId ?? 'x'}.epub`,
  ...overrides,
})

describe('bookshelf filters', () => {
  afterEach(() => {
    setCurrentUser(undefined)
    setHostContext(undefined as never)
    vi.unstubAllGlobals()
  })

  beforeEach(() => {
    vi.stubGlobal('localStorage', memoryLocalStorage())
    setActivePinia(createPinia())
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        folder: {
          list: async () => [],
          add: async () => ({ id: 'f', parentId: null, name: 'F', sortOrder: 0 }),
        },
      },
    } as never)
  })

  it('filters by one shelf status at a time, including sync and folder subtree', () => {
    const bookshelf = useBookshelfStore()
    bookshelf.folders = [
      { id: 'root', parentId: null, name: 'Root', sortOrder: 0 },
      { id: 'child', parentId: 'root', name: 'Child', sortOrder: 0 },
    ]
    bookshelf.resources = [
      book({ id: 1, simpleId: 'unread', fileName: 'unread.epub' }),
      book({ id: 2, simpleId: 'reading', fileName: 'reading.epub', progress: 0.4, lastReadDate: 1 }),
      book({ id: 3, simpleId: 'read', fileName: 'read.epub', progress: 1, folderId: 'child' }),
      book({
        id: 4,
        simpleId: 'cloud',
        fileName: 'cloud.epub',
        from: 'googledrive',
        progress: 0.2,
      }),
    ]

    const ids = () => bookshelf.filteredResources.map((item) => item.simpleId).sort()

    bookshelf.setShelfFilter('reading')
    expect(ids()).toEqual(['cloud', 'reading'])

    bookshelf.setShelfFilter('unread')
    expect(ids()).toEqual(['unread'])

    bookshelf.setShelfFilter('read')
    bookshelf.setSelectedFolder('root')
    expect(ids()).toEqual(['read'])

    bookshelf.setShelfFilter('all')
    bookshelf.setSelectedFolder('root')
    expect(ids()).toEqual(['read'])

    bookshelf.setShelfFilter('all')
    bookshelf.setSelectedFolder(UNCATEGORIZED_FOLDER_ID)
    expect(ids()).toEqual(['cloud', 'reading', 'unread'])

    bookshelf.setSelectedFolder(ALL_FOLDER_ID)
    bookshelf.setShelfFilter('unsynced')
    expect(ids()).toEqual(['cloud', 'read', 'reading', 'unread'])

    bookshelf.setShelfFilter('synced')
    expect(ids()).toEqual([])

    bookshelf.setShelfFilter('reading')
    expect(ids()).toEqual(['cloud', 'reading'])
  })

  it('hides unmarked synced files while scope is selected', () => {
    setCurrentUser({ bookSyncScope: 'selected' } as User)
    const bookshelf = useBookshelfStore()
    bookshelf.bindShelfEvents({
      userSession: getHostContext().services.userSession,
      events: { on: () => undefined, off: () => undefined },
    } as unknown as IBookshelfPorts)
    bookshelf.resources = [
      book({ id: 1, simpleId: 'local', fileName: 'local.epub' }),
      book({
        id: 2,
        simpleId: 'drive',
        fileName: 'drive.epub',
        from: 'googledrive',
        customFileId: 'drive-1',
        fileSynced: true,
      }),
      book({
        id: 3,
        simpleId: 'picked',
        fileName: 'picked.epub',
        fileSynced: true,
        allowSync: true,
      }),
    ]

    bookshelf.setShelfFilter('unsynced')
    expect(bookshelf.filteredResources.map((item) => item.simpleId).sort()).toEqual(['drive', 'local'])

    bookshelf.setShelfFilter('synced')
    expect(bookshelf.filteredResources.map((item) => item.simpleId)).toEqual(['picked'])
  })

  it('searches every book while the search box is open, then restores the shelf filters', () => {
    const bookshelf = useBookshelfStore()
    bookshelf.folders = [{ id: 'notes', parentId: null, name: 'Notes', sortOrder: 0 }]
    bookshelf.resources = [
      book({ id: 1, simpleId: 'alpha', fileName: 'alpha.epub', folderId: 'notes', importDate: 1 }),
      book({
        id: 2,
        simpleId: 'beta',
        fileName: 'beta.epub',
        progress: 0.4,
        lastReadDate: 1,
      }),
      book({ id: 3, simpleId: 'alpha-read', fileName: 'alpha-read.epub', progress: 1, importDate: 5 }),
    ]
    bookshelf.setShelfFilter('recent')
    bookshelf.setSelectedFolder('notes')

    bookshelf.setShelfSearchOpen(true)
    expect(bookshelf.filteredResources.map((item) => item.simpleId).sort()).toEqual([
      'alpha',
      'alpha-read',
      'beta',
    ])
    bookshelf.setKeyword('alpha')
    expect(bookshelf.filteredResources.map((item) => item.simpleId).sort()).toEqual([
      'alpha',
      'alpha-read',
    ])

    bookshelf.setShelfSearchOpen(false)
    bookshelf.setKeyword('')
    expect(bookshelf.shelfFilter).toBe('recent')
    expect(bookshelf.selectedFolderId).toBe('notes')
    expect(bookshelf.filteredResources.map((item) => item.simpleId)).toEqual(['alpha'])
  })

  it('persists shelf filter and folder in bookshelf prefs', () => {
    const bookshelf = useBookshelfStore()
    bookshelf.setShelfFilter('read')
    bookshelf.setSelectedFolder('root')
    const stored = JSON.parse(localStorage.getItem('keepcape.bookshelf.prefs') ?? '{}') as {
      shelfFilter: string
      selectedFolderId: string
    }
    expect(stored.shelfFilter).toBe('read')
    expect(stored.selectedFolderId).toBe('root')

    bookshelf.setShelfFilter('unsynced')
    const next = JSON.parse(localStorage.getItem('keepcape.bookshelf.prefs') ?? '{}') as {
      shelfFilter: string
    }
    expect(next.shelfFilter).toBe('unsynced')
  })

  it('migrates a legacy unsynced flag ahead of the old read status', () => {
    localStorage.setItem(
      'keepcape.bookshelf.prefs',
      JSON.stringify({ readStatus: 'read', onlyUnsynced: true }),
    )
    const bookshelf = useBookshelfStore()
    expect(bookshelf.shelfFilter).toBe('unsynced')
  })

  it('migrates a legacy read status when the unsynced flag is off', () => {
    localStorage.setItem(
      'keepcape.bookshelf.prefs',
      JSON.stringify({ readStatus: 'reading', onlyUnsynced: false }),
    )
    const bookshelf = useBookshelfStore()
    expect(bookshelf.shelfFilter).toBe('reading')
  })

  it('keeps the previous library filter while the imported page is active', () => {
    const bookshelf = useBookshelfStore()
    bookshelf.resources = [
      book({ id: 1, simpleId: 'reading', progress: 0.4, lastReadDate: 1, importDate: 10 }),
      book({ id: 2, simpleId: 'unread', importDate: 20 }),
    ]
    bookshelf.setShelfFilter('reading')
    bookshelf.setShelfFilter('recent')

    expect(bookshelf.libraryShelfFilter).toBe('reading')
    expect(bookshelf.libraryResources.map((item) => item.simpleId)).toEqual(['reading'])
    expect(bookshelf.importedResources.map((item) => item.simpleId)).toEqual(['unread', 'reading'])
    expect(bookshelf.filteredResources.map((item) => item.simpleId)).toEqual(['unread', 'reading'])

    bookshelf.setShelfFilter(bookshelf.libraryShelfFilter)
    expect(bookshelf.shelfFilter).toBe('reading')
    expect(bookshelf.filteredResources.map((item) => item.simpleId)).toEqual(['reading'])
  })
})
