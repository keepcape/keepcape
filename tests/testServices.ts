import { createUserSession } from '@/user/userQueries'
import { createAskAiImage } from '@/image/askAi/askAiImage'
import { createReaderMarkerLookup } from '@/services/mark/createReaderMarkerLookup'
import { createTestLlmClient, createTestModelProvider } from './testLlm'

export const createTestServices = () => {
  const userSession = createUserSession()
  return {
    googleDrive: {},
    collectedImage: {},
    saveImage: {},
    baidu: {},
    dropbox: {},
    oneDrive: {},
    opds: {},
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
    userSession,
    askAiImage: createAskAiImage(),
    markerLookup: createReaderMarkerLookup(),
    llm: createTestLlmClient(),
    modelProvider: createTestModelProvider(),
  }
}
