import type { IEventEmitter } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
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

export type ShareCommentLanguage = {
  code: string
  title: string
}

export type ShareCommentDeps = {
  httpClient: IHttpClient
  storage: IStorage
  events: Pick<IEventEmitter, 'emit'>
  llm: {
    complete: (request: {
      taskId: string
      platformId: string
      model: string
      purpose: string
      responseLanguage: string
      quotaNotice: string
      loginNotice: string
      signal?: AbortSignal
      messages: Array<{ role: string; content: string }>
      body: {
        stream: boolean
        max_completion_tokens: number
        enable_thinking: boolean
      }
    }) => Promise<{ success: boolean; content?: string }>
  }
  modelProvider: {
    getInuseModel: () => Promise<{ platformId: string; model: string }>
  }
  getReplyLanguage: () => Promise<ShareCommentLanguage>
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
  const inuseModel = await deps.modelProvider.getInuseModel()
  const language = await deps.getReplyLanguage()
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

  const response = await deps.llm.complete({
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
