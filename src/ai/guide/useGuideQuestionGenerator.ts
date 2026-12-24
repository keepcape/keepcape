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
        client: deps.llm,
        modelProvider: deps.modelProvider,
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
        isLoggedIn: deps.isLoggedIn,
      })
    })()
  }
  return cached
}

export const resetGuideQuestionGenerator = () => {
  cached = undefined
}
