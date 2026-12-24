import type { IHostContext } from './IHostContext'
import type { IAppServices } from './IAppServices'
import { createUserSession } from './user/userQueries'
import { createAskAiImage } from './image/askAi/askAiImage'
import { createReaderMarkerLookup } from './services/mark/createReaderMarkerLookup'
import { createUnavailableLlmClient, createUnavailableModelProvider } from './ai/llm/unavailableLlm'

let currentContext: IHostContext | undefined

const ensureTestServices = (context: IHostContext) => {
  if (!context || typeof context !== 'object') {
    return
  }
  const host = context as IHostContext & { services?: Partial<IAppServices> }
  host.services ??= {} as IAppServices
  host.services.userSession ??= createUserSession()
  host.services.askAiImage ??= createAskAiImage()
  host.services.markerLookup ??= createReaderMarkerLookup()
  host.services.llm ??= createUnavailableLlmClient()
  host.services.modelProvider ??= createUnavailableModelProvider()
  host.services.tts ??= {
    get: async () => {
      throw new Error('TTS is not available')
    },
    reset: async () => undefined,
  }
  host.services.appCache ??= {
    register: () => undefined,
    list: async () => [],
    clear: async () => undefined,
    subscribe: () => () => undefined,
    getSnapshot: () => null,
    markBytesStale: () => undefined,
    dispose: () => undefined,
  }
}

export const getHostContext = () => {
  if (!currentContext) {
    throw new Error('AppHost has not been started. Call start() first.')
  }
  return currentContext
}

export const hasHostContext = () => currentContext != null

export const setHostContext = (context: IHostContext) => {
  ensureTestServices(context)
  currentContext = context
}

export const joinHostAssetUrl = (path: string) => {
  if (!hasHostContext()) {
    return path.replace(/^\//, '')
  }
  const baseUrl = getHostContext().baseUrl
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return `${normalizedBase}${path.replace(/^\//, '')}`
}
