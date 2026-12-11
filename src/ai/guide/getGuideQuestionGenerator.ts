import { getHostContext } from '@/hostContext'
import { getLlm } from '@/ai/llm'
import { loadAiReplyLanguage } from '../chat/aiPrefs'
import { getSegmentSummaryGenerator } from '../summary/getSegmentSummaryGenerator'
import { createGuideQuestionGenerator } from './GuideQuestionGenerator'
import type { IGuideQuestionGenerator } from './IGuideQuestionGenerator'

let cached: Promise<IGuideQuestionGenerator> | undefined

export const getGuideQuestionGenerator = (): Promise<IGuideQuestionGenerator> => {
  if (!cached) {
    cached = (async () => {
      const { storage, account, events } = getHostContext()
      const llm = await getLlm()
      const summaries = await getSegmentSummaryGenerator()
      return createGuideQuestionGenerator({
        llm,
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
