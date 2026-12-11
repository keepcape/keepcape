import { useLlmClient, useModelProvider } from '@/ai/llm'
import { loadAiReplyLanguage } from '../chat/aiPrefs'
import {
  useSegmentSummaryGenerator,
  type SegmentSummaryGeneratorContextDeps,
} from '../summary/useSegmentSummaryGenerator'
import { createGuideQuestionGenerator } from './GuideQuestionGenerator'
import type { IGuideQuestionGenerator } from './IGuideQuestionGenerator'

let cached: Promise<IGuideQuestionGenerator> | undefined

export const useGuideQuestionGenerator = (
  deps: SegmentSummaryGeneratorContextDeps,
): Promise<IGuideQuestionGenerator> => {
  if (!cached) {
    cached = (async () => {
      const summaries = await useSegmentSummaryGenerator(deps)
      return createGuideQuestionGenerator({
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
        kv: deps.storage.kv,
        summaryGenerator: summaries,
        getResponseLanguage: () =>
          loadAiReplyLanguage({
            httpClient: deps.httpClient,
            storage: deps.storage,
            locale: deps.locale,
          }),
        getUser: () => deps.account.getUser(),
        events: deps.events,
      })
    })()
  }
  return cached
}

export const resetGuideQuestionGenerator = () => {
  cached = undefined
}
