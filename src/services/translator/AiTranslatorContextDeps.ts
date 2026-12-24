import type { IEventEmitter, ILocale } from '@foxycape/core/kernal'
import type { IAccount, IAiQuota } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import type { ITranslator } from './ITranslator'
import type { EdgeTranslatorContextDeps } from './useEdgeTranslator'

export type GetAiTranslator = (deps: AiTranslatorContextDeps) => Promise<ITranslator>

export type AiTranslatorCompleteRequest = {
  taskId: string
  platformId: string
  model: string
  messages: unknown
  body?: unknown
  maxToolRoundTrips?: number
  responseLanguage?: string
  quality?: 'medium' | 'high' | 'low'
  purpose?: string
  quotaNotice?: 'dialog' | 'toast' | 'none'
  loginNotice?: 'dialog' | 'none'
  signal?: AbortSignal
}

export type AiTranslatorCompleteCallbacks = {
  onChunk?: (event: { content?: string; done?: boolean }) => void | Promise<void>
  executeToolCall?: (call: unknown) => Promise<string>
  getExternalReasoningPrefix?: () => string
}

export type AiTranslatorLlmClient = {
  complete(
    request: AiTranslatorCompleteRequest,
    callbacks?: AiTranslatorCompleteCallbacks,
  ): Promise<{ success: boolean; content?: string }>
  cancel(taskId: string): Promise<void>
  cancelAll(): Promise<void>
  resolveModel(
    input?: unknown,
    messages?: unknown,
  ): Promise<{ platformId: string; model: string; capability: string }>
}

export type AiTranslatorModelProvider = {
  getInuseModel(): Promise<{ platformId: string; model: string; modelLabel: string }>
  getSettings(
    custom?: boolean,
  ): Promise<Array<{ id: string; apiKey?: string; isOfficial?: boolean }>>
  getModel(capability: string): Promise<{ platformId: string; model: string }>
}

export type AiTranslatorContextDeps = EdgeTranslatorContextDeps & {
  apiClient: IApiClient
  account: IAccount
  aiQuota: IAiQuota
  locale: ILocale
  events: Pick<IEventEmitter, 'emit'>
  isLoggedIn: () => boolean
  llm: AiTranslatorLlmClient
  modelProvider: AiTranslatorModelProvider
  getAiTranslator?: GetAiTranslator
}
