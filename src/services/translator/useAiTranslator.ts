import type { IEventEmitter, ILocale } from '@foxycape/core/kernal'
import type { IAccount, IAiQuota } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import type { AITranslator } from '@/ai/translator'
import {
  useEdgeTranslator,
  type EdgeTranslatorContextDeps,
} from './useEdgeTranslator'

export type AiTranslatorContextDeps = EdgeTranslatorContextDeps & {
  apiClient: IApiClient
  account: IAccount
  aiQuota: IAiQuota
  locale: ILocale
  events: Pick<IEventEmitter, 'emit'>
}

let cached: AITranslator | undefined

export const resetAiTranslator = () => {
  cached = undefined
}

export const useAiTranslator = async (deps: AiTranslatorContextDeps): Promise<AITranslator> => {
  if (!cached) {
    const [{ AITranslator }, { useLlmClient, useModelProvider }] = await Promise.all([
      import('@/ai/translator'),
      import('@/ai/llm'),
    ])
    cached = new AITranslator({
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
      languages: useEdgeTranslator({ httpClient: deps.httpClient, storage: deps.storage }),
    })
  }
  return cached
}
