import 'fake-indexeddb/auto'
import { config } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, beforeEach } from 'vitest'
import { localePortsKey } from '@/i18n/useLocale'
import { hasHostContext, setHostContext } from '@/hostContext'
import type { IHostContext } from '@/IHostContext'
import { createCheckout } from '@/user-center/plans/checkout'
import { createRestorePurchases } from '@/user-center/restorePurchases'
import { createUserSession } from '@/user/userQueries'
import { createAskAiImage } from '@/image/askAi/askAiImage'
import { createReaderMarkerLookup } from '@/services/mark/createReaderMarkerLookup'
import { createTestLlmClient, createTestModelProvider } from './testLlm'

const testLocale = {
  onLanguageChange: () => () => {},
  getText: (_key: string, defaultText: string, named?: Record<string, unknown>) => {
    if (!named) {
      return defaultText
    }
    return defaultText.replace(/\{(\w+)\}/g, (_, key: string) => String(named[key] ?? `{${key}}`))
  },
  getCurrentLanguage: () => 'en-US',
  getSupportedLanguages: () => [],
}

const testDevice = {
  getHostType: () => 'web',
  getDeviceType: () => 'desktop',
  getOS: () => 'windows',
  getOSThemeName: () => 'light',
  getLanguage: () => 'en-US',
}

const testUserSession = createUserSession()

const testHost = {
  services: {
    googleDrive: {},
    collectedImage: {},
    saveImage: {},
    baidu: {},
    dropbox: {},
    oneDrive: {},
    opds: {},
    checkout: createCheckout({
      device: testDevice,
      payment: undefined,
      appConfig: {},
      locale: testLocale,
    }),
    restorePurchases: createRestorePurchases({
      device: testDevice,
      payment: undefined,
      apiClient: { get: async () => ({ success: true, data: { itemList: [] } }) },
      account: { refreshUser: async () => undefined },
      isLoggedIn: () => testUserSession.isLoggedIn(),
    }),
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
    userSession: testUserSession,
    askAiImage: createAskAiImage(),
    markerLookup: createReaderMarkerLookup(),
    llm: createTestLlmClient(),
    modelProvider: createTestModelProvider(),
  },
  locale: testLocale,
  getText: testLocale.getText,
  device: testDevice,
  apiClient: {
    get: async () => ({ success: true, data: [] }),
    post: async () => ({ success: true, data: [] }),
  },
  settings: {
    appearance: {
      language: 'en-US',
      colorScheme: 'system',
      followSystemReaderTheme: false,
      readerThemeName: 'default',
    },
    tabs: {},
    reader: {},
    subscribe: () => () => {},
    getResolvedColorScheme: () => 'light',
  },
  events: { on: () => {}, off: () => {}, emit: () => true },
  owner: { getOwnerId: async () => 'guest' },
  account: { getOwnerId: async () => 'guest', getUser: async () => undefined },
  storage: {
    kv: {
      get: async () => null,
      set: async () => undefined,
      getAll: async () => new Map(),
    },
    resource: {
      list: async () => [],
      getBySimpleId: async () => undefined,
    },
    readingProgress: {
      get: async () => undefined,
      set: async () => undefined,
    },
  },
  fileVisitor: {
    supportFileSystem: () => false,
    exists: async () => true,
  },
  cloudSyncSettings: { bookSyncScope: 'all', storageBackend: 'official' },
  cloudSynchronizer: {
    state: 'idle',
    allowsSyncPlan: () => false,
    startIfEnabled: async () => undefined,
  },
  baseUrl: 'http://localhost/',
} as unknown as IHostContext

if (typeof globalThis.DOMMatrix === 'undefined') {
  globalThis.DOMMatrix = class DOMMatrix {
    a = 1
    b = 0
    c = 0
    d = 1
    e = 0
    f = 0

    constructor(init?: string | Iterable<number>) {
      const values = typeof init === 'string'
        ? init.match(/-?\d*\.?\d+(?:e[-+]?\d+)?/gi)?.map(Number)
        : init
          ? [...init]
          : undefined
      if (!values || values.length < 6) {
        return
      }
      this.a = values[0] ?? 1
      this.b = values[1] ?? 0
      this.c = values[2] ?? 0
      this.d = values[3] ?? 1
      this.e = values[4] ?? 0
      this.f = values[5] ?? 0
    }
  } as unknown as typeof DOMMatrix
}

config.global.plugins = [createPinia()]
config.global.provide = {
  [localePortsKey as symbol]: {
    locale: {
      onLanguageChange: () => () => {},
      getText: (_key: string, defaultText: string, named?: Record<string, unknown>) => {
        if (!named) {
          return defaultText
        }
        return defaultText.replace(/\{(\w+)\}/g, (_, key: string) => String(named[key] ?? `{${key}}`))
      },
      getCurrentLanguage: () => 'en-US',
      getSupportedLanguages: () => [],
    },
    device: {
      getLanguage: () => 'en-US',
    },
  },
}

if (typeof document !== 'undefined' && !document.getElementById('overlay-root')) {
  const overlayRoot = document.createElement('div')
  overlayRoot.id = 'overlay-root'
  document.body.appendChild(overlayRoot)
}

beforeEach(() => {
  if (!hasHostContext()) {
    setHostContext(testHost)
  }
})

afterEach(() => {
  document.getElementById('overlay-root')?.replaceChildren()
  testUserSession.setCurrentUser(undefined)
  setHostContext(testHost)
})
