import type { ChatCompletionMessageParam } from 'openai/resources'
import { contentPartsToChatParams } from '../llm/contentPartsToChatParams'
import type { ContentPart } from '../llm/contentParts'
import { orderChatMessages } from '@/storage/models/llmChat'
import type { LlmMessage } from './types'

const assistantReplyText = (reply: LlmMessage) => {
  const direct = reply.content?.trim()
  if (direct) {
    return reply.content
  }
  const parts = reply.contents
  if (!parts?.length) {
    return ''
  }
  for (let index = parts.length - 1; index >= 0; index -= 1) {
    const part = parts[index]
    if (part.type === 'assistant' && part.content?.trim()) {
      return part.content
    }
  }
  return ''
}

export const completedTurnsToParts = (messages: LlmMessage[]): ContentPart[] => {
  const ordered = orderChatMessages(messages)
  const parts: ContentPart[] = []
  for (const item of ordered) {
    if (item.role !== 'user') {
      continue
    }
    const reply = ordered.find(
      (candidate) => candidate.role === 'assistant' && candidate.inputMessageId === item.id,
    )
    if (!reply || reply.state === 'generating' || reply.state === 'error') {
      continue
    }
    const text = assistantReplyText(reply)
    if (!text) {
      continue
    }
    parts.push({ type: 'user', content: item.input })
    parts.push({ type: 'assistant', content: text })
  }
  return parts
}

export const dropConsecutiveUserMessages = (
  messages: ChatCompletionMessageParam[],
): ChatCompletionMessageParam[] => {
  const out: ChatCompletionMessageParam[] = []
  for (const message of messages) {
    if (message.role === 'user' && out.at(-1)?.role === 'user') {
      out.pop()
    }
    out.push(message)
  }
  return out
}

export const messagesToChatHistory = (messages: LlmMessage[]): ChatCompletionMessageParam[] =>
  dropConsecutiveUserMessages(contentPartsToChatParams(completedTurnsToParts(messages)))
