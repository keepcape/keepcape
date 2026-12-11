import type { IEventEmitter, ILocale } from '@foxycape/core/kernal'
import type { IAccount, IAiQuota } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import type { AITranslator } from '@/ai/translator'
import { getHostContext } from '@/hostContext'
import type { IStorage } from '@/storage/IStorage'
import { EdgeTranslator } from './EdgeTranslator'
import { AiPlatformName, type ITranslator } from './ITranslator'

export type AiTranslatorContextDeps = {
  apiClient: IApiClient
  account: IAccount
  aiQuota: IAiQuota
  storage: IStorage
  locale: ILocale
  events: Pick<IEventEmitter, 'emit'>
}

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

export const useAiTranslator = async (deps: AiTranslatorContextDeps): Promise<AITranslator> => {
  if (!cache.ai) {
    const [{ AITranslator }, { useLlmClient, useModelProvider }] = await Promise.all([
      import('@/ai/translator'),
      import('@/ai/llm'),
    ])
    cache.ai = new AITranslator({
      client: useLlmClient(
        {
          apiClient: deps.apiClient,
          account: deps.account,
          aiQuota: deps.aiQuota,
          kv: deps.storage.kv,
          locale: deps.locale,
        },
        deps.events,
      ),
      modelProvider: useModelProvider(
        { kv: deps.storage.kv, account: deps.account, locale: deps.locale },
        deps.events,
      ),
      languages: getEdgeTranslator(),
    })
  }
  return cache.ai
}

export const getTranslator = async (type: string): Promise<ITranslator> => {
  if (type === AiPlatformName) {
    const { apiClient, account, aiQuota, storage, locale, events } = getHostContext()
    return await useAiTranslator({ apiClient, account, aiQuota, storage, locale, events })
  }
  return getEdgeTranslator()
}
