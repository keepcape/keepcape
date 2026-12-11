import { getHostContext } from '@/hostContext'
import { useLlmClient, useModelProvider } from '@/ai/llm'
import { loadAiReplyLanguage } from '../chat/aiPrefs'
import { getSegmentSummaryGenerator } from '../summary/getSegmentSummaryGenerator'
import { createGuideQuestionGenerator } from './GuideQuestionGenerator'
import type { IGuideQuestionGenerator } from './IGuideQuestionGenerator'

let cached: Promise<IGuideQuestionGenerator> | undefined

export const getGuideQuestionGenerator = (): Promise<IGuideQuestionGenerator> => {
  if (!cached) {
    cached = (async () => {
      const { apiClient, account, aiQuota, storage, events, locale } = getHostContext()
      const summaries = await getSegmentSummaryGenerator()
      return createGuideQuestionGenerator({
        client: useLlmClient(
          { apiClient, account, aiQuota, kv: storage.kv, locale },
          events,
        ),
        modelProvider: useModelProvider({ kv: storage.kv, account, locale }, events),
        kv: storage.kv,
        summaryGenerator: summaries,
        getResponseLanguage: loadAiReplyLanguage,
        getUser: () => account.getUser(),
        events,
      })
    })()
  }
  return cached
}

export const resetGuideQuestionGenerator = () => {
  cached = undefined
}
