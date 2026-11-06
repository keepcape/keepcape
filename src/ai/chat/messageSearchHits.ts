import type { LlmMessage } from './types'
import type { LlmMessageSearchHit } from '@/storage/ILlmChatStorage'

const SNIPPET_BEFORE = 24
const SNIPPET_AFTER = 48

const inputText = (input: LlmMessage['input']) => {
  if (typeof input === 'string') {
    return input
  }
  return input
    .map((part) => (part.type === 'text' ? part.text ?? '' : ''))
    .filter(Boolean)
    .join('\n')
}

const snippetAround = (text: string, index: number, length: number) => {
  const start = Math.max(0, index - SNIPPET_BEFORE)
  const end = Math.min(text.length, index + length + SNIPPET_AFTER)
  let snippet = text.slice(start, end).replace(/\s+/g, ' ').trim()
  if (start > 0) {
    snippet = `…${snippet}`
  }
  if (end < text.length) {
    snippet = `${snippet}…`
  }
  return snippet
}

/** One hit per non-overlapping keyword occurrence in input text, then content. */
export const collectMessageSearchHits = (message: LlmMessage, needle: string): LlmMessageSearchHit[] => {
  const keyword = needle.trim().toLowerCase()
  if (!keyword || !message.id || !message.chatId) {
    return []
  }
  const texts = [inputText(message.input), message.content ?? ''].filter((text) => text.length > 0)
  const hits: LlmMessageSearchHit[] = []
  let occurrence = 0
  for (const text of texts) {
    const lower = text.toLowerCase()
    let from = 0
    while (from < lower.length) {
      const index = lower.indexOf(keyword, from)
      if (index < 0) {
        break
      }
      hits.push({
        chatId: message.chatId,
        messageId: message.id,
        role: message.role,
        snippet: snippetAround(text, index, keyword.length),
        createdAt: message.createdAt,
        occurrence,
      })
      occurrence += 1
      from = index + keyword.length
    }
  }
  return hits
}
