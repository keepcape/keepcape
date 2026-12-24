import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { loadSampleEpubFile } from '@/reader/openSource'
import ResourceActionSheet from '@/components/bookshelf/ResourceActionSheet.vue'
import AppTopBar from '@/components/app-shell/AppTopBar.vue'
import HomePage from '@/pages/HomePage.vue'
import { resetMobileHistoryStack } from '@/composables'
import { useHomeShellStore, useWorkspaceStore } from '@/stores'
import { setHostContext } from '@/hostContext'
import { APPEARANCE_DEFAULTS, READER_DEFAULTS, TABS_DEFAULTS } from '@/settings'
import type { IHostContext } from '@/IHostContext'
import { setCurrentUser, type User } from '../testUserSession'
import { createUserSession } from '@/user/userQueries'
import * as requestAppReview from '@/app-review/requestAppReview'

Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }),
})

vi.mock('@/reader/openSource', async () => {
  const actual = await vi.importActual<typeof import('@/reader/openSource')>('@/reader/openSource')
  return {
    ...actual,
    loadSampleEpubFile: vi.fn(
      async () =>
        new File([new Uint8Array([1, 2, 3])], actual.SAMPLE_EPUB_FILE_NAME, {
          type: 'application/epub+zip',
        }),
    ),
  }
})

vi.mock('@/reader/createReader', () => {
  const createStubReader = () => ({
    id: 'reader-1',
    loaded: false,
    disposed: false,
    options: { themeName: 'default' },
    open: vi.fn(),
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

const mountHome = () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(HomePage, {
    global: {
      plugins: [pinia],
    },
  })
  setActivePinia(pinia)
  mountedHome = wrapper
  return {
    wrapper,
    workspace: useWorkspaceStore(pinia),
    homeShell: useHomeShellStore(pinia),
  }
}

let mountedHome: { unmount: () => void } | undefined

const markShelfLoaded = async (bookshelf: ReturnType<typeof useBookshelfStore>) => {
  const seeded = [...bookshelf.resources]
  await bookshelf.loadResources({
    storage: {},
    owner: { getOwnerId: async () => 'guest' },
    events: { on: () => {}, off: () => {}, emit: () => true },
  } as never)
  bookshelf.resources = seeded
}

const seedShelfBook = async () => {
  const bookshelf = useBookshelfStore()
  bookshelf.resources = [
    {
      id: 1,
      simpleId: 'demo',
      from: 'local',
      fileName: 'demo.epub',
      title: 'Demo',
    },
  ]
  await markShelfLoaded(bookshelf)
}

const openUserRail = async (wrapper: {
  find: (selector: string) => { exists: () => boolean }
  get: (selector: string) => { trigger: (event: string) => Promise<void> }
}) => {
  if (wrapper.find('[data-id="toggle-user-rail"]').exists()) {
    await wrapper.get('[data-id="toggle-user-rail"]').trigger('click')
    await flushPromises()
    return
  }
  await wrapper.get('[data-id="bookshelf-more"]').trigger('click')
  await flushPromises()
  const button = document.querySelector<HTMLButtonElement>('[data-id="toggle-user-rail"]')
  button?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await flushPromises()
}

const shellHost = (deviceType = 'desktop', os = 'windows') => ({
  baseUrl: 'http://localhost/',
  apiClient: {
    get: async () => ({ success: true, data: [] }),
    post: async () => ({ success: true, data: [] }),
  },
  account: {},
  aiQuota: {},
  storage: { kv: {} },
  crypto: {},
  httpClient: {},
  fileVisitor: { supportFileSystem: () => false },
  cloudSynchronizer: {
    state: 'idle',
    allowsSyncPlan: () => false,
    startIfEnabled: async () => undefined,
  },
  cloudSyncSettings: { bookSyncScope: 'all', storageBackend: 'official' },
  events: { on: vi.fn(), off: vi.fn(), emit: vi.fn() },
  settings: {
    appearance: { ...APPEARANCE_DEFAULTS, language: 'en-US' },
    tabs: { ...TABS_DEFAULTS },
    reader: { ...READER_DEFAULTS },
    firstUsedAt: undefined,
    subscribe: () => () => {},
    getResolvedColorScheme: () => 'light',
    patchAppearance: vi.fn(async () => undefined),
    patchTabs: vi.fn(async () => undefined),
    patchReader: vi.fn(async () => undefined),
    getResolvedColorScheme: () => 'light',
  },
  locale: {
    onLanguageChange: () => () => {},
    getText: (_key: string, defaultText: string) => defaultText,
    getCurrentLanguage: () => 'en-US',
    getSupportedLanguages: () => [],
  },
  device: {
    getHostType: () => 'web',
    getDeviceType: () => deviceType,
    getOS: () => os,
    getOSThemeName: () => 'light',
    getLanguage: () => 'en-US',
  },
  services: {
    googleDrive: {},
    collectedImage: {},
    saveImage: {},
    baidu: {},
    dropbox: {},
    oneDrive: {},
    opds: {},
    checkout: {
      canCheckout: () => false,
      listCheckoutPlatforms: () => [],
      isNativePay: () => false,
      cancel: () => undefined,
    },
    restorePurchases: {
      canRestore: () => false,
      restore: async () => undefined,
    },
    netdiskCredentials: {
      readAccessToken: async () => '',
      remove: async () => false,
    },
    tts: {
      get: async () => {
        throw new Error('TTS is not available in tests')
      },
      reset: async () => undefined,
    },
    appCache: {
      register: () => undefined,
      list: async () => [],
      clear: async () => undefined,
      subscribe: () => () => undefined,
      getSnapshot: () => null,
      markBytesStale: () => undefined,
      dispose: () => undefined,
    },
    userSession: createUserSession(),
  },
})

describe('HomePage shell', () => {
  beforeEach(() => {
    setHostContext(shellHost() as unknown as IHostContext)
  })

  afterEach(() => {
    try {
      mountedHome?.unmount()
    } catch {
      // A test may already have unmounted its wrapper.
    }
    mountedHome = undefined
    resetMobileHistoryStack()
    setCurrentUser(undefined)
  })

  it('renders the app shell with shelf controls', async () => {
    const pinia = createPinia()
    vi.spyOn(useBookshelfStore(pinia), 'canChooseDirectories').mockReturnValue(true)
    const wrapper = mount(HomePage, {
      global: {
        plugins: [pinia],
      },
    })
    const workspace = useWorkspaceStore()
    await flushPromises()
    await nextTick()
    expect(wrapper.find('[data-id="app-shell"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="app-top-bar"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="app-top-bar"] [data-id="toggle-user-rail"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="app-fullscreen"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-top-divider"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="home-title"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="home-mode-study"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="app-more-toggle"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-page"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-empty-import"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-empty-import-menu"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-empty-import-folder"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-empty-open"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-empty-or"]').text()).toContain('OR')
    expect(wrapper.find('[data-id="bookshelf-empty-sample"]').text()).toContain('Try a sample')
    expect(wrapper.find('[data-id="bookshelf-empty-website"]').exists()).toBe(false)
    expect(wrapper.text()).toContain('Keepcape')
    expect(wrapper.text()).toContain('Make clear what you don\'t understand.')
    expect(wrapper.find('[data-id="bookshelf-stats"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-stat-current"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-folder-toggle"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-folder-tree"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="app-top-bar"] [data-id="bookshelf-import"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-more"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-add-more"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-edit"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-search"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-read-status"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-sort"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-continue-reading"]').exists()).toBe(false)
    expect(workspace.view).toBe('home')
    await wrapper.get('[data-id="bookshelf-empty-import"]').trigger('click')
    await nextTick()
    expect(document.querySelector('[data-id="bookshelf-import-panel"]')).toBeTruthy()
    wrapper.unmount()
  })

  it('opens the bundled sample as a file from the empty shelf', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const wrapper = mount(HomePage, {
      global: {
        plugins: [pinia],
      },
    })
    mountedHome = wrapper
    await flushPromises()
    await nextTick()
    await wrapper.get('[data-id="bookshelf-empty-sample"]').trigger('click')
    await flushPromises()
    const workspace = useWorkspaceStore(pinia)
    const opened = Object.values(workspace.tabs).find((tab) => tab.url instanceof File)
    expect(opened?.url).toBeInstanceOf(File)
    const file = opened?.url as File
    expect(file.name).toBe('sample.epub')
    expect(file.name.startsWith('/')).toBe(false)
    expect(typeof opened?.url).not.toBe('string')
    expect(workspace.view).toBe('workspace')
    expect(loadSampleEpubFile).toHaveBeenCalledOnce()
  })

  it('opens the bookshelf more menu for sort and settings', async () => {
    const pinia = createPinia()
    const wrapper = mount(HomePage, {
      attachTo: document.body,
      global: {
        plugins: [pinia],
      },
    })
    await flushPromises()
    await nextTick()
    await seedShelfBook()
    await nextTick()
    await wrapper.get('[data-id="bookshelf-more"]').trigger('click')
    const moreMenu = document.querySelector('[data-id="bookshelf-more-menu"]')
    expect(moreMenu).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-sort"]')).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-sort-current"]')?.textContent).toContain('Last read')
    expect(moreMenu?.querySelector('[data-id="bookshelf-edit"]')).toBeFalsy()
    const searchToggle = wrapper.get('[data-id="bookshelf-search-toggle"]').element
    const editButton = wrapper.get('[data-id="bookshelf-edit"]').element
    expect(searchToggle.compareDocumentPosition(editButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(editButton.getAttribute('title')).toContain('Select · Edit')
    expect(document.querySelector('[data-id="bookshelf-open"]')).toBeFalsy()
    expect(document.querySelector('[data-id="bookshelf-settings-panel"]')).toBeTruthy()
    expect(moreMenu?.textContent).toContain('Document layout')
    expect(moreMenu?.textContent).toContain('Sync status')
    expect(moreMenu?.textContent).toContain('When on, show a sync status badge on each document cover')
    expect(moreMenu?.textContent).toContain('Show quick resume card')
    expect(moreMenu?.querySelector('[data-id="toggle-user-rail"]')).toBeFalsy()
    const layoutTrigger = Array.from(moreMenu?.querySelectorAll('button') ?? []).find((button) =>
      (button.textContent ?? '').includes('Grid') || (button.textContent ?? '').includes('List'),
    )
    layoutTrigger?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(document.querySelector('[data-id="app-select-grid"]')).toBeTruthy()
    expect(document.querySelector('[data-id="app-select-list"]')).toBeTruthy()
    expect(moreMenu?.querySelector('[data-id="bookshelf-list-multi-column-switch"]')).toBeFalsy()
    document.querySelector<HTMLButtonElement>('[data-id="app-select-list"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(moreMenu?.querySelector('[data-id="bookshelf-list-multi-column-switch"]')).toBeTruthy()
    expect(moreMenu?.textContent).toContain('Auto multi-column by width')
    document.querySelector<HTMLButtonElement>('[data-id="bookshelf-sort"]')
      ?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(document.querySelector('[data-id="bookshelf-sort-menu"]')).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-sort-lastReadDate"]')).toBeTruthy()
    await wrapper.get('[data-id="bookshelf-import"]').trigger('click')
    await nextTick()
    expect(document.querySelector('[data-id="bookshelf-import-panel"]')).toBeTruthy()
    expect(document.querySelector('[data-id="bookshelf-open"]')).toBeFalsy()
    wrapper.unmount()
  })

  it('closes the bookshelf more menu when opening a book', async () => {
    const openMoreMenu = () =>
      document.querySelector('[data-id="bookshelf-more-menu"][data-state="open"]')
    const pinia = createPinia()
    const wrapper = mount(HomePage, {
      attachTo: document.body,
      global: {
        plugins: [pinia],
      },
    })
    await flushPromises()
    await nextTick()
    await seedShelfBook()
    await nextTick()
    await wrapper.get('[data-id="bookshelf-more"]').trigger('click')
    expect(openMoreMenu()).toBeTruthy()
    wrapper.get('[data-id="bookshelf-item-1"]').element.dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true }),
    )
    await nextTick()
    expect(openMoreMenu()).toBeFalsy()
    await wrapper.get('[data-id="bookshelf-more"]').trigger('click')
    expect(openMoreMenu()).toBeTruthy()
    useWorkspaceStore().showWorkspace()
    await nextTick()
    expect(openMoreMenu()).toBeFalsy()
    wrapper.unmount()
  })

  it('hides the continue-reading card and can reopen it from settings', async () => {
    const pinia = createPinia()
    const wrapper = mount(HomePage, {
      attachTo: document.body,
      global: {
        plugins: [pinia],
      },
    })
    await flushPromises()
    await nextTick()
    const bookshelf = useBookshelfStore()
    bookshelf.resources = [
      {
        id: 1,
        simpleId: 'demo',
        from: 'local',
        fileName: 'demo.epub',
        title: 'Demo',
        progress: 0.4,
        lastReadDate: 10,
      },
    ]
    await nextTick()
    expect(wrapper.find('[data-id="bookshelf-continue-reading"]').exists()).toBe(true)
    await wrapper.get('[data-id="bookshelf-continue-reading-close"]').trigger('click')
    await nextTick()
    expect(wrapper.find('[data-id="bookshelf-continue-reading"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-continue-reading-dismiss-hint"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-continue-reading-dismiss-hint"]').text()).toContain('Hidden')
    await wrapper.get('[data-id="bookshelf-more"]').trigger('click')
    await nextTick()
    const resumeSwitch = document.querySelector('[data-id="bookshelf-continue-reading-switch"] button[role="switch"]')
    expect(resumeSwitch?.getAttribute('aria-checked')).toBe('false')
    resumeSwitch?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()
    expect(wrapper.find('[data-id="bookshelf-continue-reading"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('hides the continue-reading card while shelf search is open', async () => {
    const pinia = createPinia()
    const wrapper = mount(HomePage, {
      attachTo: document.body,
      global: {
        plugins: [pinia],
      },
    })
    await flushPromises()
    await nextTick()
    const bookshelf = useBookshelfStore()
    bookshelf.resources = [
      {
        id: 1,
        simpleId: 'demo',
        from: 'local',
        fileName: 'demo.epub',
        title: 'Demo',
        progress: 0.4,
        lastReadDate: 10,
      },
    ]
    await nextTick()
    expect(wrapper.find('[data-id="bookshelf-continue-reading"]').exists()).toBe(true)

    bookshelf.setShelfSearchOpen(true)
    await nextTick()
    expect(bookshelf.showContinueReading).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-continue-reading"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-continue-reading-dismiss-hint"]').exists()).toBe(false)

    bookshelf.setShelfSearchOpen(false)
    await nextTick()
    expect(wrapper.find('[data-id="bookshelf-continue-reading"]').exists()).toBe(true)

    await wrapper.get('[data-id="bookshelf-continue-reading-close"]').trigger('click')
    await nextTick()
    expect(wrapper.find('[data-id="bookshelf-continue-reading-dismiss-hint"]').exists()).toBe(true)
    bookshelf.setShelfSearchOpen(true)
    await nextTick()
    expect(wrapper.find('[data-id="bookshelf-continue-reading-dismiss-hint"]').exists()).toBe(false)
    bookshelf.setShelfSearchOpen(false)
    await nextTick()
    expect(wrapper.find('[data-id="bookshelf-continue-reading-dismiss-hint"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('shows the book title on the mobile action sheet', async () => {
    const pinia = createPinia()
    const wrapper = mount(ResourceActionSheet, {
      attachTo: document.body,
      props: {
        resource: {
          id: 1,
          simpleId: 'demo',
          from: 'local',
          fileName: 'demo.epub',
          title: 'The Long Book Name',
        },
      },
      global: {
        plugins: [pinia],
      },
    })
    await nextTick()
    expect(document.querySelector('[data-id="resource-action-sheet-title"]')?.textContent).toContain(
      'The Long Book Name',
    )
    wrapper.unmount()
  })

  it('shows the bookshelf as the home page', async () => {
    const { wrapper } = mountHome()
    expect(wrapper.find('[data-id="home-mode-study"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="home-swiper"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-page"]').exists()).toBe(true)
  })

  it('blocks native drop on the bookshelf so a dragged cover cannot replace the page', async () => {
    const { wrapper } = mountHome()
    await flushPromises()
    await nextTick()
    const page = wrapper.get('[data-id="bookshelf-page"]')
    const dragover = new Event('dragover', { bubbles: true, cancelable: true })
    const drop = new Event('drop', { bubbles: true, cancelable: true })
    page.element.dispatchEvent(dragover)
    page.element.dispatchEvent(drop)
    expect(dragover.defaultPrevented).toBe(true)
    expect(drop.defaultPrevented).toBe(true)
  })

  it('opens the user rail with grouped settings, theme and language selects', async () => {
    const { wrapper } = mountHome()
    await openUserRail(wrapper)
    expect(wrapper.find('[data-id="user-rail"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-rail-group-sync"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-rail-group-ai"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-rail-cloudStorage"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-rail-sync"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-rail-aiUsage"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-rail-aiModels"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-rail-orders"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-rail-syncSettings"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="app-theme-select"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="app-language-select"]').exists()).toBe(true)
    await wrapper.get('[data-id="app-theme-select"] button').trigger('click')
    expect(document.querySelector('[data-id="app-select-light"]')).toBeTruthy()
    expect(document.querySelector('[data-id="app-select-dark"]')).toBeTruthy()
    expect(document.querySelector('[data-id="app-select-system"]')).toBeTruthy()
    expect(wrapper.find('[data-id="user-rail-help"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-rail-feedback"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-rail-legal"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-rail-changelog"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-rail-about"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="app-about-dialog"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="app-review"]').exists()).toBe(false)
  })

  it('opens the changelog page from the rail', async () => {
    const { wrapper } = mountHome()
    await openUserRail(wrapper)
    await wrapper.get('[data-id="user-rail-changelog"]').trigger('click')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="user-center-changelog"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-changelog-empty"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-changelog-empty-version"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="changelog-request-feature"]').exists()).toBe(true)
  })

  it('opens the feedback page with contact channels and a disabled empty submit', async () => {
    const { wrapper } = mountHome()
    await openUserRail(wrapper)
    await wrapper.get('[data-id="user-rail-feedback"]').trigger('click')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="user-center-feedback"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-feedback-channels"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-feedback-channel-github"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-feedback-channel-x"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-feedback-channel-email"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-feedback-channel-qq"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-feedback-form"]').exists()).toBe(true)
    const submit = wrapper.get('[data-id="user-center-feedback-submit"]')
    expect((submit.element as HTMLButtonElement).disabled).toBe(true)
    await wrapper.get('[data-id="user-center-feedback-content"]').setValue('   ')
    expect((submit.element as HTMLButtonElement).disabled).toBe(true)
    await wrapper.get('[data-id="user-center-feedback-content"]').setValue('The search is slow')
    expect((submit.element as HTMLButtonElement).disabled).toBe(false)
  })

  it('opens the help page from the rail and expands one topic at a time', async () => {
    const { wrapper } = mountHome()
    await openUserRail(wrapper)
    await wrapper.get('[data-id="user-rail-help"]').trigger('click')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="user-center-help"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="app-help-dialog"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-help-topic-addBooks-body"]').exists()).toBe(false)
    await wrapper.get('[data-id="user-center-help-topic-addBooks"]').trigger('click')
    expect(wrapper.find('[data-id="user-center-help-topic-addBooks-body"]').exists()).toBe(true)
    await wrapper.get('[data-id="user-center-help-topic-marksAndProgress"]').trigger('click')
    expect(wrapper.find('[data-id="user-center-help-topic-addBooks-body"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-help-topic-marksAndProgress-body"]').exists()).toBe(true)
    await wrapper.get('[data-id="user-center-help-topic-marksAndProgress"]').trigger('click')
    expect(wrapper.find('[data-id="user-center-help-topic-marksAndProgress-body"]').exists()).toBe(false)
    await wrapper.get('[data-id="user-center-help-feedback"]').trigger('click')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="user-center-feedback"]').exists()).toBe(true)
  })

  it('opens the about page from the rail', async () => {
    const { wrapper, homeShell } = mountHome()
    await openUserRail(wrapper)
    await wrapper.get('[data-id="user-rail-about"]').trigger('click')
    await nextTick()
    expect(homeShell.userSection).toBe('about')
    expect(wrapper.find('[data-id="app-about-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="app-about-website"]').text()).toContain('See the full introduction')
    expect(wrapper.find('[data-id="app-about-dialog"]').exists()).toBe(false)
  })

  it('opens the app review dialog from the rail', async () => {
    const canRate = vi.spyOn(requestAppReview, 'canRequestAppReview').mockReturnValue(true)
    try {
      const { wrapper } = mountHome()
      await openUserRail(wrapper)
      expect(wrapper.find('[data-id="app-review"]').exists()).toBe(true)
      await wrapper.get('[data-id="app-review"]').trigger('click')
      await settleAsyncViews()
      expect(document.querySelector('[data-id="app-review-dialog"]')).toBeTruthy()
      expect(document.querySelector('[data-id="app-review-go"]')).toBeTruthy()
      expect(document.querySelector('[data-id="app-review-already"]')).toBeFalsy()
    } finally {
      canRate.mockRestore()
    }
  })

  it('opens a full-height panel from the end on a wide screen without a resizer', async () => {
    const { wrapper, homeShell } = mountHome()
    homeShell.isWide = true
    homeShell.openRailOverlay()
    await nextTick()
    expect(wrapper.find('[data-id="user-rail"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="panel-resizer"]').exists()).toBe(false)
    const panelClass = wrapper.get('[data-id="user-rail-panel"]').classes()
    expect(panelClass).toContain('user-rail-drawer')
    expect(panelClass).toContain('h-full')
    expect(panelClass).toContain('end-0')
    expect(panelClass).toContain('w-[min(48rem,90%)]')
    expect(panelClass).not.toContain('rounded-2xl')
    expect(wrapper.find('[data-id="menu-panel-detail"]').exists()).toBe(true)
    expect(homeShell.userSection).toBe('about')
    expect(wrapper.find('[data-id="app-about-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="menu-panel-brand"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="app-about-dialog"]').exists()).toBe(false)
  })

  it('opens the account hub from the mine tab while signed out', async () => {
    const { wrapper, homeShell } = mountHome()
    expect(homeShell.isRailVisible).toBe(false)
    expect(homeShell.userSection).toBeNull()
    homeShell.setMobileHomeTab('mine')
    await settleAsyncViews()
    expect(homeShell.mobileHomeTab).toBe('mine')
    expect(homeShell.isRailVisible).toBe(false)
    expect(wrapper.find('[data-id="user-rail-login"]').exists()).toBe(false)
    expect(homeShell.isLoginOpen).toBe(false)
    expect(homeShell.userSection).toBe('account')
    expect(wrapper.find('[data-id="user-center-account"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-sync"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="user-center-sync"]').text()).toContain('Data sync')
    const aiUsage = wrapper.get('[data-id="user-center-ai-usage"]').element
    const sync = wrapper.get('[data-id="user-center-sync"]').element
    const promotion = wrapper.get('[data-id="user-center-join-promotion"]').element
    expect(aiUsage.compareDocumentPosition(sync) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(sync.compareDocumentPosition(promotion) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(wrapper.find('[data-id="user-center-display-name"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-login"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-avatar-guest"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-change-avatar"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-rail-logout"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plan-storage"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plan-tokens"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plan-buy-tokens"]').exists()).toBe(false)

    await wrapper.get('[data-id="user-center-orders"]').trigger('click')
    expect(homeShell.isLoginOpen).toBe(true)
    expect(homeShell.userSection).toBe('account')
    homeShell.closeLogin()

    await wrapper.get('[data-id="user-center-ai-usage"]').trigger('click')
    expect(homeShell.isLoginOpen).toBe(true)
    expect(homeShell.userSection).toBe('account')
    expect(wrapper.find('[data-id="user-center-ai-usage-page"]').exists()).toBe(false)
    homeShell.closeLogin()

    await wrapper.get('[data-id="user-center-join-promotion"]').trigger('click')
    expect(homeShell.isLoginOpen).toBe(true)
    expect(homeShell.userSection).toBe('account')
    homeShell.closeLogin()

    await wrapper.get('[data-id="user-center-account-settings"]').trigger('click')
    expect(homeShell.isLoginOpen).toBe(true)
    expect(homeShell.userSection).toBe('account')
    homeShell.closeLogin()

    await wrapper.get('[data-id="user-center-plans-redeem-toggle"]').trigger('click')
    expect(homeShell.isLoginOpen).toBe(true)
    expect(wrapper.find('[data-id="user-center-plans-redeem-form"]').exists()).toBe(false)
    homeShell.closeLogin()

    await wrapper.get('[data-id="user-center-plans"]').trigger('click')
    await settleAsyncViews()
    expect(homeShell.isLoginOpen).toBe(false)
    expect(homeShell.userSection).toBe('plans')
    expect(wrapper.find('[data-id="user-center-plans-page"]').exists()).toBe(true)
  })

  it('returns the account sync button to data sync when cloud sync is turned off', async () => {
    const { wrapper, homeShell } = mountHome()
    homeShell.setMobileHomeTab('mine')
    const future = new Date(Date.now() + 60_000)
    const signedIn = {
      accessToken: 'tok',
      accessTokenExpirationTime: future,
      refreshToken: 'ref',
      refreshTokenExpirationTime: future,
      currentFileLength: 10,
      maxFileLength: 100,
    } as User
    setCurrentUser({
      ...signedIn,
      enableCloudDataSync: true,
      isVip: 1,
      vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
    })
    await nextTick()
    await settleAsyncViews()
    expect(wrapper.get('[data-id="user-center-sync"]').text()).toContain('10 Bytes / 100 Bytes')
    expect(wrapper.find('[data-id="user-center-sync-detail"]').exists()).toBe(true)
    setCurrentUser({
      ...signedIn,
      enableCloudDataSync: false,
    })
    await nextTick()
    expect(wrapper.get('[data-id="user-center-sync"]').text()).toContain('Data sync')
    expect(wrapper.find('[data-id="user-center-sync-detail"]').exists()).toBe(false)
    setCurrentUser(undefined)
  })

  it('opens sync settings from the account sync button when signed out', async () => {
    const { wrapper, homeShell } = mountHome()
    homeShell.setMobileHomeTab('mine')
    await settleAsyncViews()
    await wrapper.get('[data-id="user-center-sync"]').trigger('click')
    expect(homeShell.isLoginOpen).toBe(false)
    expect(homeShell.userSection).toBe('syncSettings')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="user-center-sync-settings"]').exists()).toBe(true)
    await wrapper.get('[data-id="home-pane-back"]').trigger('click')
    await settleAsyncViews()
    expect(homeShell.userSection).toBe('account')
    expect(wrapper.find('[data-id="user-center-account"]').exists()).toBe(true)
  })

  it('keeps the previous scroll position and hides the tab bar while drilled', async () => {
    const { wrapper, homeShell } = mountHome()
    homeShell.setMobileHomeTab('mine')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="home-tab-bar"]').exists()).toBe(true)
    expect(wrapper.findAll('.home-pager__slide').length).toBe(2)

    const hub = wrapper.get('[data-id="user-center-account"]').element as HTMLElement
    let hubScrollTop = 0
    Object.defineProperty(hub, 'scrollTop', {
      configurable: true,
      get: () => hubScrollTop,
      set: (value: number) => {
        hubScrollTop = value
      },
    })
    hub.scrollTop = 640

    await wrapper.get('[data-id="user-center-plans"]').trigger('click')
    await settleAsyncViews()
    expect(homeShell.isMobileDrilled).toBe(true)
    expect(wrapper.find('[data-id="home-tab-bar"]').exists()).toBe(false)
    expect(wrapper.get('[data-id="user-center-plans-page"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-id="user-center-account"]').isVisible()).toBe(false)

    await wrapper.get('[data-id="home-pane-back"]').trigger('click')
    await settleAsyncViews()
    expect(wrapper.get('[data-id="user-center-account"]').element).toBe(hub)
    expect(hub.scrollTop).toBe(640)
    expect(wrapper.find('[data-id="home-tab-bar"]').exists()).toBe(true)

    await wrapper.get('[data-id="user-center-system-settings"]').trigger('click')
    await settleAsyncViews()
    expect(homeShell.mobileHomeTab).toBe('settings')
    expect(homeShell.isRailOverlayOpen).toBe(false)
    expect(wrapper.find('[data-id="home-settings-panel"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="home-pane-back"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="home-tab-bar"]').exists()).toBe(false)
    expect(wrapper.findAll('.home-pager__slide').length).toBe(2)
    expect(hub.scrollTop).toBe(640)

    const menu = wrapper.get('[data-id="user-rail-menu"]').element as HTMLElement
    let menuScrollTop = 0
    Object.defineProperty(menu, 'scrollTop', {
      configurable: true,
      get: () => menuScrollTop,
      set: (value: number) => {
        menuScrollTop = value
      },
    })
    menu.scrollTop = 320

    await wrapper.get('[data-id="user-rail-help"]').trigger('click')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="user-center-help"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="user-rail-menu"]').isVisible()).toBe(false)
    expect(wrapper.find('[data-id="home-tab-bar"]').exists()).toBe(false)

    await wrapper.get('[data-id="home-pane-back"]').trigger('click')
    await settleAsyncViews()
    expect(homeShell.mobileHomeTab).toBe('settings')
    expect(wrapper.get('[data-id="user-rail-menu"]').element).toBe(menu)
    expect(menu.scrollTop).toBe(320)
    expect(hub.scrollTop).toBe(640)

    await wrapper.get('[data-id="home-pane-back"]').trigger('click')
    await settleAsyncViews()
    expect(homeShell.mobileHomeTab).toBe('mine')
    expect(wrapper.find('[data-id="home-settings-panel"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="home-tab-bar"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="user-center-account"]').element).toBe(hub)
    expect(hub.scrollTop).toBe(640)
  })

  it('returns from help to the shelf through settings and mine', async () => {
    resetMobileHistoryStack()
    const { wrapper, homeShell } = mountHome()
    const pushed: { lhxid?: string; previousId?: string }[] = []
    const nativePush = history.pushState.bind(history)
    const pushSpy = vi.spyOn(history, 'pushState').mockImplementation((data, unused, url) => {
      if (data && typeof data === 'object') {
        pushed.push(data as { lhxid?: string; previousId?: string })
      }
      nativePush(data, unused, url ?? '')
    })
    try {
      homeShell.openUserSection('help')
      await settleAsyncViews()
      await nextTick()
      expect(homeShell.userSection).toBe('help')
      expect(homeShell.mobileHomeTab).toBe('settings')
      expect(homeShell.isRailOverlayOpen).toBe(false)
      expect(wrapper.find('[data-id="user-center-help"]').exists()).toBe(true)
      expect(pushed.length).toBeGreaterThanOrEqual(3)

      const help = pushed[pushed.length - 1]
      const settings = pushed[pushed.length - 2]
      const awayFromShelf = pushed[pushed.length - 3]
      expect(help?.previousId).toBe(settings?.lhxid)
      expect(settings?.previousId).toBe(awayFromShelf?.lhxid)

      const pop = (state: { lhxid?: string } | undefined) => {
        window.dispatchEvent(new PopStateEvent('popstate', { state: state ?? null }))
      }

      pop(settings)
      await nextTick()
      expect(homeShell.settingsSection).toBeNull()
      expect(homeShell.mobileHomeTab).toBe('settings')
      expect(homeShell.userSection).toBeNull()
      expect(wrapper.find('[data-id="user-center-help"]').exists()).toBe(false)
      expect(wrapper.find('[data-id="user-rail-help"]').exists()).toBe(true)
      expect(wrapper.find('[data-id="bookshelf-page"]').exists()).toBe(true)

      pop(awayFromShelf)
      await nextTick()
      expect(homeShell.mobileHomeTab).toBe('mine')
      expect(homeShell.userSection).toBe('account')

      pop(awayFromShelf?.previousId ? { lhxid: awayFromShelf.previousId } : undefined)
      await nextTick()
      expect(homeShell.mobileHomeTab).toBe('shelf')
      expect(homeShell.userSection).toBeNull()
      expect(homeShell.isRailOverlayOpen).toBe(false)
    } finally {
      pushSpy.mockRestore()
    }
  })

  it('prompts login when enabling cloud sync while signed out', async () => {
    const { wrapper, homeShell } = mountHome()
    homeShell.openUserSection('syncSettings')
    await settleAsyncViews()
    await wrapper.get('[data-id="cloud-sync-enable"] [role="switch"]').trigger('click')
    expect(homeShell.isLoginOpen).toBe(true)
    expect(homeShell.userSection).toBe('syncSettings')
  })

  it('keeps the workspace fullscreen and hides the app shell', async () => {
    const { wrapper, workspace } = mountHome()
    workspace.showWorkspace()
    await settleAsyncViews()
    expect(wrapper.find('[data-id="app-shell"]').isVisible()).toBe(false)
    expect(wrapper.find('[data-id="workspace"]').isVisible()).toBe(true)
  })

  it('covers the bookshelf without unmounting the top bar', async () => {
    const { wrapper, homeShell } = mountHome()
    expect(wrapper.find('[data-id="app-top-bar"]').exists()).toBe(true)
    homeShell.openUserSection('orders')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="app-top-bar"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-page"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-orders"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('This feature is coming soon')
  })

  it('opens the account hub from the mine tab', async () => {
    const { wrapper, homeShell } = mountHome()
    homeShell.setMobileHomeTab('mine')
    await nextTick()
    const future = new Date(Date.now() + 60_000)
    setCurrentUser({
      accessToken: 'tok',
      accessTokenExpirationTime: future,
      refreshToken: 'ref',
      refreshTokenExpirationTime: future,
      availableAITokenCount: 12800,
    } as User)
    await nextTick()
    expect(wrapper.find('[data-id="user-rail-account"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-account"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-rail-logout"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-membership"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-plans"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-ai-usage"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="user-center-ai-usage-remaining"]').text()).toContain('12.8K left')
    await wrapper.get('[data-id="user-center-ai-usage"]').trigger('click')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="user-center-ai-usage-page"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('This feature is coming soon')
    await wrapper.get('[data-id="home-pane-back"]').trigger('click')
    await settleAsyncViews()
    await wrapper.get('[data-id="user-center-plans"]').trigger('click')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="user-center-plans-page"]').exists()).toBe(true)
    expect(wrapper.text()).not.toContain('This feature is coming soon')
    await wrapper.get('[data-id="home-pane-back"]').trigger('click')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="user-center-account"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-change-avatar"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-rail-logout"]').exists()).toBe(true)
    await wrapper.get('[data-id="user-center-account-settings"]').trigger('click')
    expect(wrapper.get('[data-id="user-rail-logout"]').isVisible()).toBe(false)
    expect(wrapper.find('[data-id="user-center-change-nickname"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-bind-email"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-rail-delete"]').exists()).toBe(true)
    await wrapper.get('[data-id="user-rail-delete"]').trigger('click')
    await settleAsyncViews()
    expect(document.querySelector('[data-id="delete-account-dialog"]')).toBeTruthy()
    expect(document.querySelector('[data-id="delete-account-dialog"]')?.textContent).toContain(
      'Deleting your account will permanently remove all your data and cannot be undone.',
    )
    document.querySelector<HTMLButtonElement>('[data-id="delete-account-confirm"]')?.click()
    await settleAsyncViews()
    expect(document.querySelector('[data-id="delete-account-second-confirm"]')).toBeTruthy()
    expect(document.querySelector('[data-id="delete-account-second-confirm"]')?.textContent).toContain(
      'Are you sure you want to delete?',
    )
    setCurrentUser(undefined)
  })

  it('opens help from the rail without leaving a plans child page first', async () => {
    resetMobileHistoryStack()
    const { wrapper, homeShell } = mountHome()
    homeShell.isWide = true
    homeShell.openUserSection('account')
    await settleAsyncViews()
    await wrapper.get('[data-id="user-center-plans"]').trigger('click')
    await settleAsyncViews()
    expect(wrapper.find('[data-id="user-center-plans-page"]').exists()).toBe(true)

    homeShell.openUserSection('help')
    await settleAsyncViews()
    expect(homeShell.userSection).toBe('help')
    expect(homeShell.isRailOverlayOpen).toBe(true)
    expect(wrapper.find('[data-id="user-center-help"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-account"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plans-page"]').exists()).toBe(false)

    await wrapper.get('[data-id="user-rail-help"]').trigger('click')
    await settleAsyncViews()
    expect(homeShell.userSection).toBe('help')
    expect(homeShell.isRailOverlayOpen).toBe(true)
    expect(wrapper.find('[data-id="user-center-help"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="app-about-panel"]').exists()).toBe(false)
  })

  it('returns to the bookshelf after leaving workspace', async () => {
    const { wrapper, workspace } = mountHome()
    workspace.showWorkspace()
    await settleAsyncViews()
    workspace.showHome()
    await nextTick()
    expect(workspace.view).toBe('home')
    expect(wrapper.find('[data-id="app-shell"]').isVisible()).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-page"]').exists()).toBe(true)
  })

  it('fills the top bar with the search field and a cancel button beside it', async () => {
    const pinia = createPinia()
    const bookshelf = useBookshelfStore(pinia)
    bookshelf.resources = [
      { id: 1, simpleId: 'alpha', from: 'local', fileName: 'alpha.epub', title: 'Alpha' },
      { id: 2, simpleId: 'beta', from: 'local', fileName: 'beta.epub', title: 'Beta' },
    ]
    await markShelfLoaded(bookshelf)
    const wrapper = mount(AppTopBar, {
      props: { shellWidth: 400 },
      global: { plugins: [pinia] },
    })
    await wrapper.get('[data-id="bookshelf-search-toggle"]').trigger('click')
    await nextTick()
    const bar = wrapper.get('[data-id="app-top-bar"]')
    expect(bar.classes()).toContain('flex')
    expect(wrapper.find('[data-id="home-title"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-import"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-stats"]').exists()).toBe(false)
    const searchBox = wrapper.get('[data-id="bookshelf-search"]').element.parentElement
    const searchRow = searchBox?.parentElement
    expect(searchRow?.classList.contains('max-w-[768px]')).toBe(true)
    const barChildren = searchRow?.parentElement?.children
    expect(barChildren?.[0]?.classList.contains('flex-1')).toBe(true)
    expect(barChildren?.[2]?.classList.contains('flex-1')).toBe(true)
    const cancel = wrapper.get('[data-id="bookshelf-search-toggle"]').element
    expect(searchBox?.contains(cancel)).toBe(false)
    expect(cancel.parentElement?.contains(searchBox ?? cancel)).toBe(true)
    await wrapper.get('[data-id="bookshelf-search"]').setValue('alpha')
    expect(bookshelf.filteredResources.map((item) => item.simpleId)).toEqual(['alpha'])
    expect(wrapper.get('[data-id="bookshelf-search-count"]').text()).toBe('1')
    wrapper.unmount()
  })

  it('keeps the all-books label when the viewport is phone width', async () => {
    const previousWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 })
    const pinia = createPinia()
    const bookshelf = useBookshelfStore(pinia)
    bookshelf.resources = [
      { id: 1, simpleId: 'alpha', from: 'local', fileName: 'alpha.epub', title: 'Alpha' },
    ]
    await markShelfLoaded(bookshelf)
    const wrapper = mount(AppTopBar, {
      props: { shellWidth: 0 },
      attachTo: document.body,
      global: { plugins: [pinia] },
    })
    await nextTick()
    expect(wrapper.get('[data-id="home-title"]').text()).toBe('')
    expect(wrapper.get('[data-id="bookshelf-stat-current"]').text()).toContain('All')
    expect(wrapper.find('[data-id="app-fullscreen"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-top-divider"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="toggle-user-rail"]').exists()).toBe(false)
    await wrapper.get('[data-id="bookshelf-more"]').trigger('click')
    await flushPromises()
    expect(document.querySelector('[data-id="bookshelf-more-menu"] [data-id="toggle-user-rail"]')).toBeNull()
    wrapper.unmount()
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth })
  })

  it('hides system settings on an empty phone shelf', async () => {
    const previousWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 375 })
    try {
      const { wrapper } = mountHome()
      await flushPromises()
      await nextTick()
      expect(wrapper.find('[data-id="bookshelf-empty"]').exists()).toBe(true)
      expect(wrapper.find('[data-id="app-top-bar"] [data-id="toggle-user-rail"]').exists()).toBe(false)
      expect(wrapper.find('[data-id="bookshelf-more"]').exists()).toBe(false)
      wrapper.unmount()
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth })
    }
  })

  it('places settings and fullscreen to the right of more on a wide shelf', async () => {
    const pinia = createPinia()
    const bookshelf = useBookshelfStore(pinia)
    bookshelf.resources = [
      { id: 1, simpleId: 'alpha', from: 'local', fileName: 'alpha.epub', title: 'Alpha' },
    ]
    await markShelfLoaded(bookshelf)
    const wrapper = mount(AppTopBar, {
      props: { shellWidth: 900 },
      attachTo: document.body,
      global: { plugins: [pinia] },
    })
    await nextTick()
    const bar = wrapper.get('[data-id="app-top-bar"]')
    const more = bar.get('[data-id="bookshelf-more"]').element
    const divider = bar.get('[data-id="bookshelf-top-divider"]').element
    const account = bar.get('[data-id="toggle-account-drawer"]').element
    const settings = bar.get('[data-id="toggle-user-rail"]').element
    const fullscreen = bar.get('[data-id="app-fullscreen"]').element
    expect(more.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(divider.compareDocumentPosition(account) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(account.compareDocumentPosition(settings) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(settings.compareDocumentPosition(fullscreen) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await wrapper.get('[data-id="bookshelf-more"]').trigger('click')
    await flushPromises()
    expect(document.querySelector('[data-id="bookshelf-more-menu"] [data-id="toggle-user-rail"]')).toBeNull()
    wrapper.unmount()
  })

  it('hides fullscreen when the device is not desktop', async () => {
    const previousWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 })
    setHostContext(shellHost('mobileAndroid', 'android') as unknown as IHostContext)
    try {
      const pinia = createPinia()
      const bookshelf = useBookshelfStore(pinia)
      bookshelf.resources = [
        { id: 1, simpleId: 'alpha', from: 'local', fileName: 'alpha.epub', title: 'Alpha' },
      ]
      await markShelfLoaded(bookshelf)
      const wrapper = mount(AppTopBar, {
        props: { shellWidth: 900 },
        global: { plugins: [pinia] },
      })
      await nextTick()
      expect(wrapper.find('[data-id="app-fullscreen"]').exists()).toBe(false)
      expect(wrapper.find('[data-id="toggle-user-rail"]').exists()).toBe(true)
      wrapper.unmount()
    } finally {
      setHostContext(shellHost() as unknown as IHostContext)
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth })
    }
  })

  it('shows fullscreen on a wide desktop shelf', async () => {
    const previousWidth = window.innerWidth
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 })
    setHostContext(shellHost('desktop', 'windows') as unknown as IHostContext)
    try {
      const pinia = createPinia()
      const bookshelf = useBookshelfStore(pinia)
      bookshelf.resources = [
        { id: 1, simpleId: 'alpha', from: 'local', fileName: 'alpha.epub', title: 'Alpha' },
      ]
      await markShelfLoaded(bookshelf)
      const wrapper = mount(AppTopBar, {
        props: { shellWidth: 900 },
        global: { plugins: [pinia] },
      })
      await nextTick()
      expect(wrapper.find('[data-id="app-fullscreen"]').exists()).toBe(true)
      wrapper.unmount()
    } finally {
      setHostContext(shellHost() as unknown as IHostContext)
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth })
    }
  })

  it('enters multi-select from the top-bar list button', async () => {
    const pinia = createPinia()
    const bookshelf = useBookshelfStore(pinia)
    bookshelf.resources = [
      { id: 1, simpleId: 'alpha', from: 'local', fileName: 'alpha.epub', title: 'Alpha' },
    ]
    await markShelfLoaded(bookshelf)
    const wrapper = mount(AppTopBar, {
      props: { shellWidth: 900 },
      global: { plugins: [pinia] },
    })
    const searchToggle = wrapper.get('[data-id="bookshelf-search-toggle"]').element
    const editButton = wrapper.get('[data-id="bookshelf-edit"]').element
    expect(searchToggle.compareDocumentPosition(editButton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    await wrapper.get('[data-id="bookshelf-edit"]').trigger('click')
    await nextTick()
    expect(bookshelf.isEditing).toBe(true)
    expect(wrapper.find('[data-id="bookshelf-batch"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('keeps the search results while multi-select is open', async () => {
    const pinia = createPinia()
    const bookshelf = useBookshelfStore(pinia)
    bookshelf.resources = [
      { id: 1, simpleId: 'alpha', from: 'local', fileName: 'alpha.epub', title: 'Alpha' },
      { id: 2, simpleId: 'beta', from: 'local', fileName: 'beta.epub', title: 'Beta' },
    ]
    await markShelfLoaded(bookshelf)
    const wrapper = mount(AppTopBar, {
      props: { shellWidth: 900 },
      global: { plugins: [pinia] },
    })
    await wrapper.get('[data-id="bookshelf-search-toggle"]').trigger('click')
    await wrapper.get('[data-id="bookshelf-search"]').setValue('alpha')
    await nextTick()
    expect(bookshelf.filteredResources.map((item) => item.simpleId)).toEqual(['alpha'])

    bookshelf.setEditing(true)
    await nextTick()
    expect(bookshelf.keyword).toBe('alpha')
    expect(bookshelf.isShelfSearchOpen).toBe(true)
    expect(bookshelf.filteredResources.map((item) => item.simpleId)).toEqual(['alpha'])
    expect(wrapper.find('[data-id="bookshelf-search"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="bookshelf-batch"]').exists()).toBe(true)

    bookshelf.setEditing(false)
    await nextTick()
    expect(wrapper.get('[data-id="bookshelf-search"]').element).toHaveProperty('value', 'alpha')
    expect(bookshelf.filteredResources.map((item) => item.simpleId)).toEqual(['alpha'])
    wrapper.unmount()
  })

  it('centers the multi-select bar, filling narrow screens and capping wide screens', async () => {
    const pinia = createPinia()
    const bookshelf = useBookshelfStore(pinia)
    bookshelf.resources = [
      { id: 1, simpleId: 'alpha', from: 'local', fileName: 'alpha.epub', title: 'Alpha' },
    ]
    await markShelfLoaded(bookshelf)
    bookshelf.setEditing(true)
    const narrow = mount(AppTopBar, {
      props: { shellWidth: 400 },
      global: { plugins: [pinia] },
    })
    expect(narrow.get('[data-id="app-top-bar"]').classes()).toContain('flex')
    expect(narrow.find('[data-id="home-title"]').exists()).toBe(false)
    expect(narrow.find('[data-id="bookshelf-import"]').exists()).toBe(false)
    expect(narrow.find('[data-id="toggle-user-rail"]').exists()).toBe(false)
    expect(narrow.get('[data-id="bookshelf-batch"]').classes()).toContain('justify-between')
    expect(narrow.get('[data-id="bookshelf-batch"]').element.parentElement?.classList.contains('flex-1')).toBe(true)
    expect(narrow.find('[data-id="bookshelf-cancel-edit"]').exists()).toBe(true)
    expect(narrow.find('[data-id="bookshelf-select-all"]').exists()).toBe(true)
    narrow.unmount()

    const wide = mount(AppTopBar, {
      props: { shellWidth: 900 },
      global: { plugins: [pinia] },
    })
    expect(wide.find('[data-id="home-title"]').exists()).toBe(false)
    expect(wide.find('[data-id="bookshelf-import"]').exists()).toBe(false)
    expect(wide.find('[data-id="toggle-user-rail"]').exists()).toBe(false)
    const wideBar = wide.get('[data-id="bookshelf-batch"]').element.parentElement
    expect(wideBar?.classList.contains('w-[400px]')).toBe(true)
    expect(wideBar?.classList.contains('max-w-full')).toBe(true)
    wide.unmount()
  })
})
