import type { ILocale } from '@foxycape/core/kernal'
import type { ChatCompletionContentPart, ChatCompletionCreateParams } from 'openai/resources'
import type { IAccount, IAiQuota } from '@/account'
import type { IApiClient } from '@/api/IApiClient'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { ContentPart, LlmToolCall } from './contentParts'

/** Business purpose of this LLM call (chat, summary, quiz, extract-terms, …). */
export type LlmPurpose = 'chat' | 'summary' | 'review' | 'translate' | 'vision' | (string & {})

export type Thinking = {
  type?: 'disabled' | 'enabled' | 'auto'
}

export type CustomChatCompletionCreateParams = ChatCompletionCreateParams & {
  thinking?: Thinking | null
  enable_search?: boolean
  enable_thinking?: boolean
  text?: { format?: unknown }
}

export type TokenUsage = {
  total_tokens?: number
  prompt_tokens?: number
  completion_tokens?: number
  prompt_tokens_details?: PromptTokensDetails
}

export type PromptTokensDetails = {
  cached_tokens?: number
}

export type LlmChunkEvent = {
  chunk: unknown
  content?: string
  reasoningContent?: string
  taskId?: string
  done?: boolean
  finishReason?: string
  tool_calls?: LlmToolCall[]
}

export type LlmCompleteResult = {
  success: boolean
  content: string
  reasoningContent?: string
  usage?: TokenUsage
  requestId?: string
  responseCode?: number
  finishReason?: string
  tool_calls?: LlmToolCall[]
  contents?: ContentPart[]
}

export type LlmCompleteRequest = {
  taskId: string
  platformId: string
  model: string
  /** Caller-built conversation including system / history / user. */
  messages: ChatCompletionCreateParams['messages']
  body?: Omit<CustomChatCompletionCreateParams, 'messages' | 'model'>
  maxToolRoundTrips?: number
  /** Official proxy `language` header. Must be a BCP-47 language code, not a display name. */
  responseLanguage?: string
  quality?: 'medium' | 'high' | 'low'
  /** Business purpose of this call (summary, quiz, extract-terms, …). Sent as header `purpose`. */
  purpose?: LlmPurpose
  /** How to surface official quota exhaustion (420). Defaults to `dialog`. */
  quotaNotice?: 'dialog' | 'toast' | 'none'
  /** How to surface a missing login (34). Defaults to `dialog`. */
  loginNotice?: 'dialog' | 'none'
  signal?: AbortSignal
}

export type LlmCompleteCallbacks = {
  onChunk?: (event: LlmChunkEvent) => void | Promise<void>
  executeToolCall?: (call: LlmToolCall) => Promise<string>
  getExternalReasoningPrefix?: () => string
}

export type LlmSetting = {
  id: string
  platform: string
  models: LlmModel[]
  baseUrl: string
  apiKey?: string
  isOfficial?: boolean
  preferModels?: string[]
  providerWebsite?: string
}

export type LlmModel = {
  name: string
  title?: string
  isInUse?: boolean
  maxInput?: number
  maxOutput?: number
  supportReasoning?: boolean
  supportJson?: boolean
  supportMultimodal?: boolean
  isOfficial?: boolean
  preferSummary?: boolean
  supportLongContext?: boolean
}

export type LlmDeps = {
  apiClient: IApiClient
  account: IAccount
  aiQuota: IAiQuota
  kv: IKVStorage
  locale: ILocale
  isLoggedIn: () => boolean
}

export type HistoryToChatParamsOptions = {
  includeToolTrace?: boolean
}

export type ResolveModelInput = string | Array<ChatCompletionContentPart>
