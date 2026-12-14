import type { IEventEmitter } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { loadAiReplyLanguage } from '@/ai/chat/aiPrefs'
import { useLlmClient, useModelProvider, type LlmDeps } from '@/ai/llm'
import type { IStorage } from '@/storage/IStorage'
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

export type ShareCommentDeps = LlmDeps & {
  httpClient: IHttpClient
  storage: IStorage
  events: Pick<IEventEmitter, 'emit'>
}

export type ShareCommentRequest = {
  sourceText: string
  bookTitle?: string
  resultKind?: ShareResultKind | null
  resultText?: string
  signal?: AbortSignal
}

export const generateShareComment = async (
  deps: ShareCommentDeps,
  input: ShareCommentRequest,
): Promise<string> => {
  const { MemberFeatureDenied, handleMemberFeature } = await import('@/membership/featureAccess')
  if (!(await handleMemberFeature('ai'))) {
    throw new MemberFeatureDenied()
  }
  const inuseModel = await useModelProvider(
    { kv: deps.kv, account: deps.account, locale: deps.locale },
    deps.events,
  ).getInuseModel()
  const language = await loadAiReplyLanguage({
    httpClient: deps.httpClient,
    storage: deps.storage,
    locale: deps.locale,
  })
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
    {
      apiClient: deps.apiClient,
      account: deps.account,
      aiQuota: deps.aiQuota,
      kv: deps.kv,
      locale: deps.locale,
    },
    deps.events,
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
