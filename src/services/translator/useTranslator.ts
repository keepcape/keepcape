import { AiPlatformName, type ITranslator } from './ITranslator'
import { resetAiTranslator, useAiTranslator, type AiTranslatorContextDeps } from './useAiTranslator'
import { resetEdgeTranslator, useEdgeTranslator } from './useEdgeTranslator'

export const resetTranslatorCache = () => {
  resetEdgeTranslator()
  resetAiTranslator()
}

export const useTranslator = async (
  deps: AiTranslatorContextDeps,
  type: string,
): Promise<ITranslator> => {
  if (type === AiPlatformName) {
    return await useAiTranslator(deps)
  }
  return useEdgeTranslator({ httpClient: deps.httpClient, storage: deps.storage })
}
