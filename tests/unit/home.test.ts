import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { openBookshelfResource, openWorkspaceSource } from '@/bookshelf/openBookshelfResource'
import { resetMobileHistoryStack } from '@/composables'
import { pageExitHoldMs } from '@/motion/pageTransition'
import HomePage from '@/pages/HomePage.vue'
import { useWorkspaceStore } from '@/stores'

const openShelfResource = (
  resource: Parameters<typeof openBookshelfResource>[0],
) => openBookshelfResource(resource, useWorkspaceStore())

const openWorkspaceFile = (
  source: unknown,
  title?: string,
  extra?: { fileName?: string; extension?: string },
) => openWorkspaceSource(source, useWorkspaceStore(), title, extra)

const CLOSE_SECTION_TIP_KEY = 'keepcape.workspace.closeSectionTipSeen'

const memoryStorage = new Map<string, string>()

const stubLocalStorage = () => {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => memoryStorage.get(key) ?? null,
    setItem: (key: string, value: string) => {
      memoryStorage.set(key, value)
    },
    removeItem: (key: string) => {
      memoryStorage.delete(key)
    },
  })
}

const setViewportWidth = (width: number) => {
  Object.defineProperty(window, 'innerWidth', {
    configurable: true,
    value: width,
  })
}

const { readerOpen } = vi.hoisted(() => ({
  readerOpen: vi.fn(),
}))

vi.mock('@/reader/createReader', () => {
  const createStubReader = () => ({
    id: 'reader-1',
    loaded: false,
    disposed: false,
    options: { themeName: 'default' },
    open: readerOpen,
    dispose: vi.fn(),
    changeTheme: vi.fn(async () => undefined),
    getRenderer: vi.fn(() => undefined),
    getFileParser: vi.fn(() => undefined),
    getRootContainer: vi.fn(() => undefined),
    mediaTypeRegistry: { register: vi.fn() },
    services: {
      get: vi.fn(async () => undefined),
      add: vi.fn(),
    },
    events: {
      on: vi.fn(),
      off: vi.fn(),
      emit: vi.fn(),
    },
  })
  return {
    createReaderInstance: vi.fn(async () => createStubReader()),
  }
})

const settleAsyncViews = async () => {
  await vi.dynamicImportSettled()
  await flushPromises()
  await nextTick()
}

let activeWrapper: { unmount: () => void } | undefined

const trackWrapper = <T extends { unmount: () => void }>(wrapper: T) => {
  activeWrapper?.unmount()
  activeWrapper = wrapper
  return wrapper
}

const openWorkspace = async () => {
  const pinia = createPinia()
  const wrapper = trackWrapper(mount(HomePage, {
    global: {
      plugins: [pinia],
    },
  }))
  const workspace = useWorkspaceStore()
  workspace.showWorkspace()
  await settleAsyncViews()
  return { wrapper, workspace }
}

describe('HomePage', { timeout: 15000 }, () => {
  beforeEach(() => {
    resetMobileHistoryStack()
    memoryStorage.clear()
    stubLocalStorage()
    setViewportWidth(1280)
  })

  afterEach(() => {
    activeWrapper?.unmount()
    activeWrapper = undefined
    resetMobileHistoryStack()
    document.querySelectorAll('[data-id="close-section-tip"]').forEach((node) => node.remove())
    vi.unstubAllGlobals()
  })

  it('shows the bookshelf as the entry page', () => {
    const wrapper = trackWrapper(mount(HomePage, {
      global: {
        plugins: [createPinia()],
      },
    }))
    const workspace = useWorkspaceStore()
    expect(workspace.view).toBe('home')
    expect(wrapper.find('[data-id="app-shell"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-page"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="workspace"]').exists()).toBe(false)
  })

  it('opens workspace from home with a single history layer', async () => {
    const pushState = vi.spyOn(history, 'pushState')
    const historyBack = vi.spyOn(history, 'back')
    const { workspace } = await openWorkspace()

    expect(workspace.hasOpenedWorkspace).toBe(true)
    expect(workspace.isShelfFromWorkspace).toBe(false)
    expect(pushState).toHaveBeenCalledTimes(1)
    expect(historyBack).not.toHaveBeenCalled()
    pushState.mockRestore()
    historyBack.mockRestore()
  })

  it('does not push a history layer when returning to the bookshelf from workspace', async () => {
    const pushState = vi.spyOn(history, 'pushState')
    const historyBack = vi.spyOn(history, 'back')
    const { workspace } = await openWorkspace()
    pushState.mockClear()
    historyBack.mockClear()

    workspace.showBookshelf()
    await nextTick()

    expect(workspace.isShelfFromWorkspace).toBe(true)
    expect(workspace.hasOpenedWorkspace).toBe(true)
    expect(pushState).not.toHaveBeenCalled()
    expect(historyBack).not.toHaveBeenCalled()
    pushState.mockRestore()
    historyBack.mockRestore()
  })

  it('does not history.back when opening another book from the shelf', async () => {
    const pushState = vi.spyOn(history, 'pushState')
    const historyBack = vi.spyOn(history, 'back')
    const { workspace } = await openWorkspace()
    workspace.showBookshelf()
    await nextTick()
    pushState.mockClear()
    historyBack.mockClear()

    await openShelfResource({
      id: 8,
      simpleId: 'simple-second',
      resourceId: 'sha-second',
      handle: '/static/second.epub',
      fileName: 'second.epub',
      title: 'Second',
    })
    await nextTick()

    expect(workspace.hasOpenedWorkspace).toBe(true)
    expect(workspace.isShelfFromWorkspace).toBe(false)
    expect(historyBack).not.toHaveBeenCalled()
    expect(pushState).not.toHaveBeenCalled()
    pushState.mockRestore()
    historyBack.mockRestore()
  })

  it('hides the bookshelf without unmounting after opening workspace', async () => {
    const { wrapper, workspace } = await openWorkspace()
    expect(workspace.view).toBe('workspace')
    expect(wrapper.find('[data-id="bookshelf-page"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="workspace"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="workspace-column"]').exists()).toBe(true)

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
    })
    wrapper.get('[data-id="reader-layer"]').element.dispatchEvent(
      new TransitionEvent('transitionend', { propertyName: 'transform' }),
    )
    await nextTick()
    expect(wrapper.find('[data-id="bookshelf-page"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-page"]').isVisible()).toBe(false)
    expect(wrapper.find('[data-id="workspace"]').isVisible()).toBe(true)
  })

  it('adds another reader column from the tab strip', async () => {
    const { wrapper } = await openWorkspace()

    expect(wrapper.findAll('[data-id="reader-root"]')).toHaveLength(1)
    await wrapper.get('[data-id="add-column"]').trigger('click')
    expect(wrapper.findAll('[data-id="workspace-column"]')).toHaveLength(2)
    expect(wrapper.findAll('[data-id="reader-root"]')).toHaveLength(2)
  })

  it('hides the new-column button on a narrow workspace', async () => {
    setViewportWidth(375)
    const { wrapper } = await openWorkspace()
    window.dispatchEvent(new Event('resize'))
    await nextTick()

    expect(wrapper.find('[data-id="add-column"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="add-tab"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="close-section"]').exists()).toBe(true)
  })

  it('asks once before closing a tab group from the sidebar', async () => {
    const { wrapper, workspace } = await openWorkspace()

    await wrapper.get('[data-id="close-section"]').trigger('click')
    await nextTick()
    expect(document.querySelector('[data-id="close-section-tip"]')).toBeTruthy()
    expect(workspace.view).toBe('workspace')

    document.querySelector<HTMLButtonElement>('[data-id="close-section-tip-got-it"]')?.click()
    await nextTick()
    expect(workspace.view).toBe('home')
    expect(memoryStorage.get(CLOSE_SECTION_TIP_KEY)).toBe('1')

    workspace.showWorkspace()
    await settleAsyncViews()
    await wrapper.get('[data-id="close-section"]').trigger('click')
    await nextTick()
    expect(document.querySelector('[data-id="close-section-tip"]')).toBeFalsy()
    expect(workspace.view).toBe('home')
  })

  it('keeps a remaining column active after closing one', async () => {
    const { wrapper, workspace } = await openWorkspace()

    await wrapper.get('[data-id="add-column"]').trigger('click')
    expect(wrapper.findAll('[data-id="workspace-column"]')).toHaveLength(2)

    const remainingId = workspace.columns[0]!.id
    workspace.removeColumn(workspace.columns[1]!.id)
    await nextTick()

    expect(wrapper.findAll('[data-id="workspace-column"]')).toHaveLength(1)
    expect(workspace.activeColumnId).toBe(remainingId)
    expect(wrapper.find('[data-id="reader-root"]').exists()).toBe(true)
    expect(workspace.view).toBe('workspace')
  })

  it('returns to the bookshelf after closing the last column', async () => {
    const { wrapper, workspace } = await openWorkspace()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      workspace.removeColumn(workspace.columns[0]!.id)
      await nextTick()
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve())
      })
      await nextTick()

      expect(workspace.view).toBe('home')
      expect(workspace.hasOpenedWorkspace).toBe(false)
      expect(wrapper.find('[data-id="bookshelf-page"]').isVisible()).toBe(true)
      expect(wrapper.find('[data-id="reader-layer"]').classes()).toContain('is-offscreen')
      expect(wrapper.find('[data-id="workspace"]').exists()).toBe(true)

      await vi.advanceTimersByTimeAsync(pageExitHoldMs())
      await nextTick()
      expect(wrapper.find('[data-id="workspace"]').exists()).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps workspace mounted when returning via the shelf button', async () => {
    const { wrapper, workspace } = await openWorkspace()
    workspace.showBookshelf()
    await nextTick()
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve())
    })
    await nextTick()

    expect(workspace.view).toBe('home')
    expect(workspace.hasOpenedWorkspace).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-page"]').isVisible()).toBe(true)
    expect(wrapper.find('[data-id="workspace"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="reader-layer"]').classes()).toContain('is-offscreen')
  })

  it('shows the empty open actions in the initial workspace tab', async () => {
    const { wrapper } = await openWorkspace()

    expect(wrapper.find('[data-id="empty-tab"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="empty-tab-header"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="open-from-shelf"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="open-from-local"]').exists()).toBe(true)
  })

  it('opens a source after filling an already-mounted empty tab', async () => {
    readerOpen.mockClear()
    const { wrapper } = await openWorkspace()
    await flushPromises()
    expect(readerOpen).not.toHaveBeenCalled()
    expect(wrapper.find('[data-id="empty-tab"]').exists()).toBe(true)

    openWorkspaceFile('/static/sample.epub', 'sample')
    await flushPromises()

    expect(readerOpen).toHaveBeenCalled()
    expect(wrapper.find('[data-id="empty-tab"]').exists()).toBe(false)
  })

  it('opens a book into the remaining empty column after the left column is closed', async () => {
    readerOpen.mockClear()
    const { wrapper, workspace } = await openWorkspace()
    await flushPromises()

    openWorkspaceFile('/static/book.epub', 'book')
    await flushPromises()
    expect(readerOpen).toHaveBeenCalled()
    readerOpen.mockClear()

    await wrapper.get('[data-id="add-column"]').trigger('click')
    const leftColumnId = workspace.columns[0]!.id
    workspace.removeColumn(leftColumnId)
    await nextTick()

    expect(workspace.columns).toHaveLength(1)
    expect(wrapper.find('[data-id="empty-tab"]').exists()).toBe(true)

    openWorkspaceFile('/static/book.epub', 'book')
    await flushPromises()

    expect(readerOpen).toHaveBeenCalled()
    expect(wrapper.find('[data-id="empty-tab"]').exists()).toBe(false)
  })

  it('passes stored ids when opening a bookshelf resource', async () => {
    readerOpen.mockClear()
    await openWorkspace()
    await flushPromises()

    await openShelfResource({
      id: 7,
      simpleId: 'simple-db',
      resourceId: 'sha-db',
      handle: '/static/from-shelf.epub',
      fileName: 'from-shelf.epub',
      title: 'From shelf',
    })
    await flushPromises()

    expect(readerOpen).toHaveBeenCalledWith(
      '/static/from-shelf.epub',
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        id: 'simple-db',
        metadata: expect.objectContaining({
          title: 'From shelf',
          fileName: 'from-shelf.epub',
        }),
      }),
    )
  })

  it('opens a remote-only bookshelf resource without a local handle', async () => {
    readerOpen.mockClear()
    await openWorkspace()
    await flushPromises()

    await openShelfResource({
      id: 9,
      simpleId: 'simple-remote',
      resourceId: 'sha-remote',
      remoteResourceId: 'oss-9',
      fileName: 'cloud.epub',
      extension: '.epub',
      title: 'Cloud book',
    })
    await flushPromises()

    expect(readerOpen).toHaveBeenCalledWith(
      undefined,
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        id: 'simple-remote',
        extension: '.epub',
      }),
    )
  })

  it('keeps a remote-only book when opening another book into a new empty tab', async () => {
    const { workspace } = await openWorkspace()
    await flushPromises()

    await openShelfResource({
      id: 9,
      simpleId: 'simple-remote',
      resourceId: 'sha-remote',
      remoteResourceId: 'oss-9',
      fileName: 'cloud.epub',
      extension: '.epub',
      title: 'Cloud book',
    })
    await flushPromises()

    const firstTabId = workspace.activeColumn?.activeTabId
    expect(firstTabId).toBeTruthy()
    expect(workspace.tabs[firstTabId!]?.payload?.bookshelfId).toBe(9)

    const emptyTabId = workspace.addTab(workspace.activeColumnId!)
    expect(emptyTabId).toBeTruthy()
    expect(workspace.activeColumn?.activeTabId).toBe(emptyTabId)

    await openShelfResource({
      id: 10,
      simpleId: 'simple-second',
      resourceId: 'sha-second',
      remoteResourceId: 'oss-10',
      fileName: 'second.epub',
      extension: '.epub',
      title: 'Second cloud',
    })
    await flushPromises()

    expect(workspace.activeColumn?.tabIds).toHaveLength(2)
    expect(workspace.tabs[firstTabId!]?.payload?.bookshelfId).toBe(9)
    expect(workspace.tabs[emptyTabId!]?.payload?.bookshelfId).toBe(10)
    expect(workspace.activeColumn?.activeTabId).toBe(emptyTabId)
  })

  it('opens a file handle without querying permission', { timeout: 15000 }, async () => {
    const handle = {
      name: 'book.epub',
      queryPermission: vi.fn(async () => 'prompt' as PermissionState),
      requestPermission: vi.fn(async () => 'granted' as PermissionState),
    }
    readerOpen.mockClear()
    const { workspace } = await openWorkspace()
    await flushPromises()

    await openShelfResource({
      id: 14,
      simpleId: 'simple-handle',
      handle: handle as never,
      remoteResourceId: 'oss-14',
      fileName: 'book.epub',
      title: 'Handle book',
    })
    await settleAsyncViews()

    expect(handle.queryPermission).not.toHaveBeenCalled()
    expect(handle.requestPermission).not.toHaveBeenCalled()
    expect(readerOpen).toHaveBeenCalledWith(
      handle,
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ id: 'simple-handle' }),
    )
    expect(workspace.view).toBe('workspace')
  })

  it('opens the remote copy after a stored file path fails', async () => {
    readerOpen.mockReset()
    readerOpen.mockRejectedValueOnce(new Error('Unable to access the file'))
    readerOpen.mockResolvedValueOnce(undefined)
    await openWorkspace()
    await flushPromises()

    await openShelfResource({
      id: 11,
      simpleId: 'simple-opfs',
      handle: 'books/demo.epub',
      remoteResourceId: 'oss-11',
      fileName: 'demo.epub',
      extension: '.epub',
      title: 'Stored',
    })
    await settleAsyncViews()

    expect(readerOpen).toHaveBeenNthCalledWith(
      1,
      'books/demo.epub',
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ id: 'simple-opfs' }),
    )
    expect(readerOpen).toHaveBeenNthCalledWith(
      2,
      undefined,
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ id: 'simple-opfs' }),
    )
  })

  it('leaves a disk-path failure on the reader without a second remote request', async () => {
    readerOpen.mockReset()
    readerOpen.mockRejectedValueOnce(new Error('Unable to access the file'))
    const { wrapper } = await openWorkspace()
    await flushPromises()

    await openShelfResource({
      id: 12,
      simpleId: 'simple-disk',
      handle: 'H:\\books\\demo.epub',
      remoteResourceId: 'oss-12',
      fileName: 'demo.epub',
      title: 'Disk',
    })
    await settleAsyncViews()

    expect(readerOpen).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain('Unable to access the file')
  })

  it('enters the reader when a shelf book has no file', async () => {
    const { wrapper, workspace } = await openWorkspace()
    await flushPromises()

    await openShelfResource({
      id: 13,
      simpleId: 'simple-none',
      fileName: 'gone.epub',
      title: 'Gone',
    })
    await settleAsyncViews()

    const tabId = workspace.activeColumn?.activeTabId
    expect(workspace.tabs[tabId!]?.payload?.bookshelfId).toBe(13)
    expect(workspace.view).toBe('workspace')
    expect(wrapper.text()).toContain('This book has no file to open.')
  })
})
