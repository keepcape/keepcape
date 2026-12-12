import type { ChatCompletionContentPart } from 'openai/resources'
import type { ContentPart, DeeperKind } from '../llm/contentParts'
import type { TokenUsage } from '../llm/types'

export type ResourceRef = {
  simpleId: string
  title: string
  cover?: string
}

export type ChatScope = {
  simpleIds: string[]
}

export type DocumentCitation = {
  id: string
  simpleId: string
  resourceTitle: string
  url?: string
  fileIndex?: number
  pageNumber?: number
  startTextOffset?: number
  endTextOffset?: number
  snippet?: string
  navPointTitle?: string
  /** TOC entry href, such as `chapter.xhtml#anchor`. Distinct from the spine {@link url}. */
  navUrl?: string
  /** Element name used to jump back to a quoted image. */
  tagName?: string
  /** Element index used with {@link tagName} to jump back to a quoted image. */
  tagIndex?: number
  /** PDF destination for a quoted image, same shape as the image viewer uses. */
  pdfDest?: string
}

export type LlmChatType = 'chat' | (string & {})

export type LlmChat = {
  id: string
  type: LlmChatType
  title: string
  titleIsModifiedByUser?: boolean
  titleIsModified?: boolean
  createdAt: number
  updatedAt: number
  scope: ChatScope
}

export type MessageRole = 'developer' | 'system' | 'user' | 'assistant' | 'tool' | 'function'

export type LlmMessageState = 'loading' | 'done' | 'error' | 'generating'

export type LlmMessage = {
  id: string
  chatId: string
  createdAt?: number
  model?: string
  role: MessageRole
  input: string | Array<ChatCompletionContentPart>
  content: string
  reasoningContent?: string
  displayReasoningContent?: boolean
  contents?: ContentPart[]
  inputMessageId?: string
  usage?: TokenUsage
  requestId?: string
  state?: LlmMessageState
  error?: string
  /** Locations of fragments this message actually cites, not the full retrieval set. */
  citations?: DocumentCitation[]
  relatedQuestions?: string[]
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
