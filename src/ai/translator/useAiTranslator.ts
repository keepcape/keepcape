import type { AITranslator } from './AITranslator'
import type { ILlmClient } from '@/ai/llm/ILlmClient'
import type { ILlmModelProvider } from '@/ai/llm/model/ILlmModelProvider'
import {
  useEdgeTranslator,
} from '@/services/translator/useEdgeTranslator'
import type { AiTranslatorContextDeps } from '@/services/translator/AiTranslatorContextDeps'

let cached: AITranslator | undefined

export const resetAiTranslator = () => {
  cached = undefined
}

export const useAiTranslator = async (deps: AiTranslatorContextDeps): Promise<AITranslator> => {
  if (!cached) {
    const { AITranslator } = await import('./AITranslator')
    cached = new AITranslator({
      client: deps.llm as ILlmClient,
      modelProvider: deps.modelProvider as ILlmModelProvider,
      languages: useEdgeTranslator({ httpClient: deps.httpClient, storage: deps.storage }),
    })
  }
  return cached
}
