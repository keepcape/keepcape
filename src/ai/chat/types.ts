import type { ChatCompletionContentPart } from 'openai/resources'
import type { ContentPart, DeeperKind } from '../llm/contentParts'
import type { TokenUsage } from '../llm/types'
import type {
  ChatScope,
  DocumentCitation,
  LlmChat,
  LlmChatType,
  LlmMessage as StoredLlmMessage,
  LlmMessageState,
  MessageRole,
} from '@/storage/models'

export type ResourceRef = {
  simpleId: string
  title: string
  cover?: string
}

export type {
  ChatScope,
  DocumentCitation,
  LlmChat,
  LlmChatType,
  LlmMessageState,
  MessageRole,
}

export type LlmMessage = Omit<StoredLlmMessage, 'input' | 'contents' | 'usage'> & {
  input: string | Array<ChatCompletionContentPart>
  contents?: ContentPart[]
  usage?: TokenUsage
}

export type AiDraft = {
  text?: string
  citation?: DocumentCitation
  autoSend?: boolean
  displayInput?: string
  images?: string[]
  /** Sent with the next turn only. Not shown and not stored on the message. */
  imageContext?: string
  /** Learn-more handoff. Stored on the user message so regenerate keeps the exception. */
  deeperKind?: DeeperKind
}
