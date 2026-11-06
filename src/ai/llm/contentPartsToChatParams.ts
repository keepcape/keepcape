import type { ChatCompletionContentPart, ChatCompletionMessageParam } from 'openai/resources'
import type { ContentPart, LlmToolCall } from './contentParts'
import type { HistoryToChatParamsOptions } from './types'

const isAssistantContentEmpty = (content: string | null | undefined) =>
  content == null || (typeof content === 'string' && content.trim() === '')

const userContentToHistoryText = (
  content: string | Array<ChatCompletionContentPart> | null | undefined,
): string | null => {
  if (content == null) {
    return null
  }
  if (typeof content === 'string') {
    const t = content.trim()
    return t.length > 0 ? content : null
  }
  const text = content
    .filter((p): p is ChatCompletionContentPart & { type: 'text' } => p.type === 'text')
    .map((p) => p.text ?? '')
    .join('\n')
    .trim()
  return text.length > 0 ? text : null
}

/**
 * Convert stored content parts to Chat Completions messages.
 * History user turns keep text only — prior image_url parts are dropped to save tokens.
 * Default omits tool traces; set `includeToolTrace` for the full tool protocol.
 */
export const contentPartsToChatParams = (
  parts: ContentPart[],
  options?: HistoryToChatParamsOptions,
): ChatCompletionMessageParam[] => {
  const includeToolTrace = options?.includeToolTrace === true
  const out: ChatCompletionMessageParam[] = []
  for (const part of parts) {
    if (part.type === 'user') {
      let line = userContentToHistoryText(part.content)
      if (line == null && part.displayInput?.trim()) {
        line = part.displayInput.trim()
      }
      if (line != null) {
        out.push({ role: 'user', content: line })
      }
    } else if (part.type === 'assistant') {
      if (!includeToolTrace) {
        if (isAssistantContentEmpty(part.content)) {
          continue
        }
        out.push({
          role: 'assistant' as const,
          content: part.content ?? null,
        })
        continue
      }
      out.push({
        role: 'assistant' as const,
        content: part.content ?? null,
        ...(part.tool_calls?.length ? { tool_calls: part.tool_calls } : {}),
      })
    } else if (part.type === 'tool') {
      if (includeToolTrace) {
        out.push({
          role: 'tool',
          tool_call_id: part.tool_call_id,
          content: part.content,
        })
      }
    }
  }
  return out
}

export const messagesContainImageUrl = (messages: ChatCompletionMessageParam[] | undefined): boolean => {
  if (!messages?.length) {
    return false
  }
  for (const msg of messages) {
    const c = msg.content
    if (c == null) {
      continue
    }
    if (Array.isArray(c)) {
      for (const part of c as ChatCompletionContentPart[]) {
        if (part.type === 'image_url') {
          return true
        }
      }
    }
  }
  return false
}

export type { ContentPart, LlmToolCall }
