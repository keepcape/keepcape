import type { AITranslator } from '@/ai/translator'
import { getHostContext } from '@/hostContext'
import { EdgeTranslator } from './EdgeTranslator'
import { AiPlatformName, type ITranslator } from './ITranslator'

type TranslatorCache = {
  edge?: EdgeTranslator
  ai?: AITranslator
}

let cache: TranslatorCache = {}

export const resetTranslatorCache = () => {
  cache = {}
}

export const getEdgeTranslator = (): EdgeTranslator => {
  if (!cache.edge) {
    const { httpClient, storage } = getHostContext()
    cache.edge = new EdgeTranslator({
      httpClient,
      storage: storage.kv,
    })
  }
  return cache.edge
}

export const getAiTranslator = async (): Promise<AITranslator> => {
  if (!cache.ai) {
    const [{ AITranslator }, { useLlmClient, useModelProvider }] = await Promise.all([
      import('@/ai/translator'),
      import('@/ai/llm'),
    ])
    const { apiClient, account, aiQuota, storage, locale, events } = getHostContext()
    cache.ai = new AITranslator({
      client: useLlmClient(
        { apiClient, account, aiQuota, kv: storage.kv, locale },
        events,
      ),
      modelProvider: useModelProvider({ kv: storage.kv, account, locale }, events),
      languages: getEdgeTranslator(),
    })
  }
  return cache.ai
}

export const getTranslator = async (type: string): Promise<ITranslator> => {
  if (type === AiPlatformName) {
    return await getAiTranslator()
  }
  return getEdgeTranslator()
}
