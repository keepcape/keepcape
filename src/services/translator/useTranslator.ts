import { AiPlatformName, type ITranslator } from './ITranslator'
import { resetEdgeTranslator, useEdgeTranslator } from './useEdgeTranslator'
import type { AiTranslatorContextDeps } from './AiTranslatorContextDeps'

let resetAiTranslatorCache: (() => void) | undefined

export const bindAiTranslatorReset = (reset: () => void) => {
  resetAiTranslatorCache = reset
}

export const resetTranslatorCache = () => {
  resetEdgeTranslator()
  resetAiTranslatorCache?.()
}

export const useTranslator = async (
  deps: AiTranslatorContextDeps,
  type: string,
): Promise<ITranslator> => {
  if (type === AiPlatformName) {
    if (!deps.getAiTranslator) {
      throw new Error('AI translator is unavailable.')
    }
    return await deps.getAiTranslator(deps)
  }
  return useEdgeTranslator({ httpClient: deps.httpClient, storage: deps.storage })
}
