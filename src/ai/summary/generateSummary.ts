import type { IEventEmitter } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { formatText } from '@foxycape/core/kernal/common/text'
import type { IAccount } from '@/account'
import { notifyOfficialQuotaExhausted } from '@/user/officialAiAccess'
import { isBlockedFinishReason } from '../llm/contentFilter'
import { CustomError } from '@/lib/error'
import { isSummaryAbortError, throwIfAborted } from './abort'
import type { ILlmClient } from '../llm/ILlmClient'
import { DefaultOfficialPlatformId, type ILlmModelProvider } from '../llm/model/ILlmModelProvider'

export type SummaryLlmResult = {
  summary: string
  summaryTokenCount: number
  inputTokenCount: number
}

const SUMMARY_SYSTEM = [
  'You are given an excerpt from a document.',
  'First, determine the primary language of the excerpt.',
  'Then, write a short description of the main points **exactly in that same language**.',
  'Do not use any other language. If the excerpt is in English, the description must be in English; if in Chinese, in Chinese. Never switch to the language of the user\'s question.',
  'Directly output only the description, no extra text.',
].join('\n')

export const assertOfficialTokenAvailable = async (
  platformId: string,
  getUser?: IAccount['getUser'],
  events?: Pick<IEventEmitter, 'emit'>,
  isLoggedIn: () => boolean = () => false,
) => {
  if (platformId !== DefaultOfficialPlatformId) {
    return
  }
  const user = await getUser?.()
  if (!user?.accessToken) {
    notifyOfficialQuotaExhausted(events, { intensity: 'dialog', isLoggedIn })
    throw new CustomError('not login', 'no-ai-token')
  }
  if ((user.availableAITokenCount ?? 0) <= 0) {
    notifyOfficialQuotaExhausted(events, { intensity: 'dialog', isLoggedIn })
    throw new CustomError('no ai token', 'no-ai-token')
  }
}

export const generateSummary = async (
  client: ILlmClient,
  modelProvider: ILlmModelProvider,
  content: string,
  getUser?: IAccount['getUser'],
  signal?: AbortSignal,
  events?: Pick<IEventEmitter, 'emit'>,
  isLoggedIn: () => boolean = () => false,
): Promise<SummaryLlmResult> => {
  throwIfAborted(signal)
  const inuseModel = await modelProvider.getInuseModel()
  await assertOfficialTokenAvailable(inuseModel.platformId, getUser, events, isLoggedIn)

  const formattedContent = formatText(content?.trim(), {
    removeCJWhitespace: true,
    removeConsecutiveBlankLine: true,
    removeConsecutiveWhitespaceCharacters: true,
    convertEOLToCRLF: true,
    combineLines: true,
  })

  let lastError: unknown
  for (let retry = 0; retry <= 3; retry++) {
    throwIfAborted(signal)
    try {
      const response = await client.complete({
        taskId: getRandomId(true),
        platformId: inuseModel.platformId,
        model: inuseModel.model,
        purpose: 'summary',
        messages: [
          { role: 'system', content: SUMMARY_SYSTEM },
          { role: 'user', content: formattedContent },
        ],
        signal,
        body: {
          stream: false,
          max_completion_tokens: 8000,
          enable_thinking: false,
        },
      })
      if (response?.success) {
        if (isBlockedFinishReason(response.finishReason)) {
          lastError = new Error(response.content || 'Content filtered')
          break
        }
        const usage = response.usage
        const completion = usage?.completion_tokens ?? 0
        const prompt = usage?.prompt_tokens
        const inputTokenCount =
          typeof prompt === 'number'
            ? prompt
            : typeof usage?.total_tokens === 'number'
              ? Math.max(0, usage.total_tokens - completion)
              : 0
        return {
          summary: response.content,
          summaryTokenCount: completion,
          inputTokenCount,
        }
      }
      lastError = new Error('Empty or unsuccessful summary response')
    } catch (error) {
      if (isSummaryAbortError(error)) {
        throw error
      }
      lastError = error
    }
  }
  if (lastError !== undefined) {
    throw lastError
  }
  throw new Error('Failed to generate summary')
}
