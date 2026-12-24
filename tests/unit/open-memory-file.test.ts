import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { getHostContext, setHostContext } from '@/hostContext'
import type { IBookshelfPorts } from '@/bookshelf/IBookshelfPorts'

const shelfPorts = () =>
  ({
    ...(getHostContext() as unknown as IBookshelfPorts),
    workspace: {
      columns: [],
      tabs: {},
      activeColumn: null,
      activeColumnId: null,
      setActiveTab: () => undefined,
      showWorkspace: () => undefined,
      updateTab: () => undefined,
      addTab: () => null,
    },
  }) as IBookshelfPorts

const openWorkspaceSource = vi.fn()
const chooseBookFiles = vi.fn()
const importFile = vi.fn()
const saveFile = vi.fn()
const readFile = vi.fn()

vi.mock('@/bookshelf/openBookshelfResource', () => ({
  openBookshelfResource: vi.fn(),
  openWorkspaceSource: (...args: unknown[]) => openWorkspaceSource(...args),
}))

vi.mock('@/bookshelf/chooseBookFiles', () => ({
  chooseBookFiles: (...args: unknown[]) => chooseBookFiles(...args),
  chooseBookDirectories: vi.fn(),
  getBookFileName: async (handle: string) => handle,
}))

vi.mock('@/bookshelf/cover/extractResourceCover', () => ({
  extractResourceCover: vi.fn(),
}))

describe('open file keeps URI', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    readFile.mockResolvedValue(new Blob(['epub-bytes']))
    setHostContext({
      account: { getOwnerId: async () => 'user-a' },
      owner: { getOwnerId: async () => 'user-a' },
      storage: {
        resource: {
          add: async () => undefined,
          get: async () => undefined,
          list: async () => [],
          update: async () => undefined,
        },
        folder: { list: async () => [] },
        cover: {
          get: async () => undefined,
          put: async () => undefined,
        },
        kv: {
          get: async () => null,
          set: async () => undefined,
        },
      },
      fileVisitor: {
        readFile,
        saveFile,
        getFileName: async () => '冲突.epub',
      },
      fileImporter: { importFile },
    } as never)
  })

  afterEach(() => {
    setHostContext(undefined as never)
    vi.clearAllMocks()
  })

  it('opens a content URI as a string and does not import or read the body', async () => {
    const uri = 'content://com.android.fileexplorer/book.epub'
    const bookshelf = useBookshelfStore()
    await bookshelf.openExternalFile(shelfPorts(), uri, {
      fileName: '冲突.epub',
    })
    expect(importFile).not.toHaveBeenCalled()
    expect(saveFile).not.toHaveBeenCalled()
    expect(readFile).not.toHaveBeenCalled()
    expect(bookshelf.resources).toHaveLength(0)
    expect(openWorkspaceSource).toHaveBeenCalledTimes(1)
    const [source, , title, extra] = openWorkspaceSource.mock.calls[0]
    expect(source).toBe(uri)
    expect(title).toBe('冲突.epub')
    expect(extra).toEqual({ fileName: '冲突.epub', extension: '.epub' })
  })

  it('opens a picked content URI as a string and does not import', async () => {
    const uri = 'content://media/external/file/12'
    chooseBookFiles.mockResolvedValue([uri])
    const bookshelf = useBookshelfStore()
    await bookshelf.openFile(shelfPorts())
    expect(importFile).not.toHaveBeenCalled()
    expect(saveFile).not.toHaveBeenCalled()
    expect(readFile).not.toHaveBeenCalled()
    expect(openWorkspaceSource).toHaveBeenCalledTimes(1)
    expect(openWorkspaceSource.mock.calls[0][0]).toBe(uri)
  })

  it('opens an iOS tmp path as a string without reading the body', async () => {
    const path = 'file:///var/mobile/Containers/Data/Application/tmp/Inbox/book.epub'
    const bookshelf = useBookshelfStore()
    await bookshelf.openExternalFile(shelfPorts(), path, { fileName: 'book.epub' })
    expect(readFile).not.toHaveBeenCalled()
    expect(saveFile).not.toHaveBeenCalled()
    expect(importFile).not.toHaveBeenCalled()
    expect(openWorkspaceSource.mock.calls[0][0]).toBe(path)
  })

  it('opens a browser File as the tab source', async () => {
    const file = new File(['epub-bytes'], 'web.epub')
    chooseBookFiles.mockResolvedValue([file])
    const bookshelf = useBookshelfStore()
    await bookshelf.openFile(shelfPorts())
    expect(openWorkspaceSource).toHaveBeenCalledTimes(1)
    expect(openWorkspaceSource.mock.calls[0][0]).toBe(file)
    expect(openWorkspaceSource.mock.calls[0][2]).toBe('web.epub')
  })

  it('shows a readable error when a browser File is empty', async () => {
    const file = new File([], 'empty.epub')
    chooseBookFiles.mockResolvedValue([file])
    const bookshelf = useBookshelfStore()
    await bookshelf.openFile(shelfPorts())
    expect(bookshelf.errorMessage).toBe('Unable to access the file')
    expect(openWorkspaceSource).not.toHaveBeenCalled()
  })
})
