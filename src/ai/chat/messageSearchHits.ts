import type { LlmMessage } from './types'
import type { LlmMessageSearchHit } from '@/storage/ILlmChatStorage'

const SNIPPET_BEFORE = 24
const SNIPPET_AFTER = 48

const storedInputText = (input: LlmMessage['input']) => {
  if (typeof input === 'string') {
    return input
  }
  return input.flatMap((part) => (part.type === 'text' ? [part.text ?? ''] : [])).join('\n')
}

/** Same string the user bubble renders: displayInput when set, otherwise the stored input. */
const visibleUserInput = (message: LlmMessage) => {
  const displayInput = message.contents?.find(
    (part): part is Extract<NonNullable<LlmMessage['contents']>[number], { type: 'user' }> =>
      part.type === 'user',
  )?.displayInput
  if (displayInput?.trim()) {
    return displayInput.trim()
  }
  return storedInputText(message.input)
}

/** Assistant replies are the only visible assistant text. Their input is the hidden prompt. */
const visibleSearchText = (message: LlmMessage) => {
  if (message.role === 'assistant') {
    return message.content ?? ''
  }
  if (message.role === 'user') {
    return visibleUserInput(message)
  }
  return ''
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

/** One hit per non-overlapping keyword occurrence in the text shown in the bubble. */
export const collectMessageSearchHits = (message: LlmMessage, needle: string): LlmMessageSearchHit[] => {
  const keyword = needle.trim().toLowerCase()
  const text = visibleSearchText(message)
  if (!keyword || !text || !message.id || !message.chatId) {
    return []
  }
  const lower = text.toLowerCase()
  const hits: LlmMessageSearchHit[] = []
  let from = 0
  let occurrence = 0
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
  return hits
}
