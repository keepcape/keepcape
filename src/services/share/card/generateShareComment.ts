import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { loadAiReplyLanguage } from '@/ai/chat/aiPrefs'
import { useLlmClient, useModelProvider } from '@/ai/llm'
import { getHostContext } from '@/hostContext'
import type { ShareResultKind } from './types'

const clip = (text: string, max: number) => {
  const trimmed = text.trim()
  if (trimmed.length <= max) {
    return trimmed
  }
  return trimmed.slice(0, max)
}

const resultLabel = (kind: ShareResultKind) => {
  if (kind === 'translate') {
    return 'Translation'
  }
  if (kind === 'explain') {
    return 'Explanation'
  }
  return 'Word lookup'
}

const SYSTEM_PROMPT = [
  'You write a short personal comment a reader might place on a share card.',
  'Write one or two sentences only.',
  'Use the requested reply language.',
  'Do not repeat the passage verbatim and do not add a title or quotation marks around the whole comment.',
  'Do not mention that you are an AI.',
  'Output the comment only.',
].join('\n')

export type ShareCommentRequest = {
  sourceText: string
  bookTitle?: string
  resultKind?: ShareResultKind | null
  resultText?: string
  signal?: AbortSignal
}

export const generateShareComment = async (input: ShareCommentRequest): Promise<string> => {
  const { apiClient, account, aiQuota, storage, locale, events } = getHostContext()
  const inuseModel = await useModelProvider({ kv: storage.kv, account, locale }, events).getInuseModel()
  const language = await loadAiReplyLanguage()
  const lines = [`Passage:\n${clip(input.sourceText, 1600)}`]
  const result = input.resultText?.trim()
  if (input.resultKind && result) {
    lines.push(`${resultLabel(input.resultKind)}:\n${clip(result, 1600)}`)
  }
  const bookTitle = input.bookTitle?.trim()
  if (bookTitle) {
    lines.push(`Book: ${bookTitle}`)
  }
  lines.push(`Reply language: ${language.title} (${language.code})`)

  const response = await useLlmClient(
    { apiClient, account, aiQuota, kv: storage.kv, locale },
    events,
  ).complete({
    taskId: getRandomId(true),
    platformId: inuseModel.platformId,
    model: inuseModel.model,
    purpose: 'chat',
    responseLanguage: language.code,
    quotaNotice: 'none',
    loginNotice: 'none',
    signal: input.signal,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: lines.join('\n\n') },
    ],
    body: {
      stream: false,
      max_completion_tokens: 180,
      enable_thinking: false,
    },
  })
  const comment = response.content?.trim()
  if (!response.success || !comment) {
    throw new Error('empty share comment')
  }
  return comment
}
