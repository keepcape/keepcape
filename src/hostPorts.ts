import type { IHostContext } from '@/IHostContext'
import type { ChatServiceContextDeps } from '@/ai/chat/useChatService'
import type {
  FulltextTranslatePrefsHost,
  FulltextTranslateRuntimeDeps,
  ReadingOrientationPorts,
} from '@/fulltext-api/ports'
import type { ReadingBackgroundHost } from '@/fulltext-translate/readingBackground/ensureReadingBackground'
import { useAiTranslator } from '@/ai/translator'
import type { RegisterFormatCapabilitiesPorts } from '@/mediaTypes/registerFormatCapabilities'
import type { CreateReaderPorts } from '@/reader/createReader'
import type { OpenReaderPorts } from '@/reader/openReader'
import type { ReaderChromePorts } from '@/reader/createReaderChrome'
import type { IMobileHistoryPort } from '@/reader-api/IMobileHistoryPort'
import type { AiTranslatorContextDeps } from '@/services/translator'

export type HostPortExtras = {
  findOpenTabSource?: ChatServiceContextDeps['findOpenTabSource']
  isEnrichingBook?: ReadingBackgroundHost['isEnrichingBook']
  history?: IMobileHistoryPort
}

export const toCreateReaderPorts = (host: IHostContext): CreateReaderPorts => ({
  baseUrl: host.baseUrl,
  preventCacheHash: host.preventCacheHash,
  device: host.device,
  locale: host.locale,
  httpClient: host.httpClient,
  internalUrlBuilder: host.internalUrlBuilder,
  fileUrlParser: host.fileUrlParser,
  globalWorker: host.globalWorker,
  apiClient: host.apiClient,
  storage: host.storage,
  owner: host.owner,
  settings: host.settings,
  readingProgress: {
    touchLastRead: (input) => host.touchReadingProgress?.(input),
  },
})

export const toRegisterFormatCapabilitiesPorts = (
  host: IHostContext,
  extras?: HostPortExtras,
): RegisterFormatCapabilitiesPorts => ({
  device: host.device,
  appWindow: host.appWindow,
  storage: host.storage,
  fontLoader: host.fontLoader,
  fontActivator: host.fontActivator,
  globalWorker: host.globalWorker,
  fileVisitor: host.fileVisitor,
  owner: host.owner,
  baseUrl: host.baseUrl,
  services: {
    saveImage: host.services.saveImage,
    collectedImage: host.services.collectedImage,
    askAiImage: host.services.askAiImage,
    markerLookup: host.services.markerLookup,
  },
  history: extras?.history,
})

export const toChatServiceDeps = (
  host: IHostContext,
  extras?: HostPortExtras,
): ChatServiceContextDeps => ({
  baseUrl: host.baseUrl,
  preventCacheHash: host.preventCacheHash,
  device: host.device,
  locale: host.locale,
  httpClient: host.httpClient,
  internalUrlBuilder: host.internalUrlBuilder,
  crypto: host.crypto,
  fileUrlParser: host.fileUrlParser,
  apiClient: host.apiClient,
  storage: host.storage,
  owner: host.owner,
  fileVisitor: host.fileVisitor,
  globalWorker: host.globalWorker,
  fontLoader: host.fontLoader,
  fontActivator: host.fontActivator,
  appWindow: host.appWindow,
  services: {
    saveImage: host.services.saveImage,
    collectedImage: host.services.collectedImage,
    markerLookup: host.services.markerLookup,
  },
  account: host.account,
  aiQuota: host.aiQuota,
  events: host.events,
  isLoggedIn: () => host.services.userSession.isLoggedIn(),
  llm: host.services.llm,
  modelProvider: host.services.modelProvider,
  findOpenTabSource: extras?.findOpenTabSource,
})

export const toReadingBackgroundHost = (
  host: IHostContext,
  extras?: HostPortExtras,
): ReadingBackgroundHost => ({
  ...toChatServiceDeps(host, extras),
  events: host.events,
  isEnrichingBook: extras?.isEnrichingBook,
})

export const toReadingOrientationPorts = (host: IHostContext): ReadingOrientationPorts => ({
  storage: host.storage,
  owner: host.owner,
})

export const toAiTranslatorDeps = (host: IHostContext): AiTranslatorContextDeps => ({
  httpClient: host.httpClient,
  storage: host.storage,
  apiClient: host.apiClient,
  account: host.account,
  aiQuota: host.aiQuota,
  locale: host.locale,
  events: host.events,
  isLoggedIn: () => host.services.userSession.isLoggedIn(),
  llm: host.services.llm,
  modelProvider: host.services.modelProvider,
  getAiTranslator: useAiTranslator,
})

export const toFulltextTranslatePrefsHost = (host: IHostContext): FulltextTranslatePrefsHost => ({
  ...toAiTranslatorDeps(host),
  storage: host.storage,
  locale: host.locale,
})

export const toFulltextTranslateRuntimeDeps = (
  host: IHostContext,
): FulltextTranslateRuntimeDeps => ({
  ...toAiTranslatorDeps(host),
  events: host.events,
  fileVisitor: host.fileVisitor,
  owner: host.owner,
})

export const toOpenReaderPorts = (
  host: IHostContext,
  extras?: HostPortExtras,
): OpenReaderPorts => ({
  format: toRegisterFormatCapabilitiesPorts(host, extras),
  theme: {
    kv: host.storage.kv,
    ports: { settings: host.settings, device: host.device },
  },
  prepare: async (reader) => {
    const { prepareFulltextPreprocessIfEnabled } = await import(
      '@/fulltext-translate/prepareFulltextPreprocess'
    )
    await prepareFulltextPreprocessIfEnabled(reader, {
      ...toFulltextTranslatePrefsHost(host),
      ...toFulltextTranslateRuntimeDeps(host),
    })
  },
})

export const toReaderChromePorts = (host: IHostContext): ReaderChromePorts => ({
  markStorage: host.storage.mark,
  translateStorage: host.storage.translate,
  kv: host.storage.kv,
  owner: host.owner,
  globalWorker: host.globalWorker,
  collectedImage: host.services.collectedImage,
  tts: host.services.tts,
  markerLookup: host.services.markerLookup,
})
