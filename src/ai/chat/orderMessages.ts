import type { LlmMessage, MessageRole } from './types'

const roleRank = (role: MessageRole | undefined) => {
  if (role === 'user') {
    return 0
  }
  if (role === 'assistant') {
    return 1
  }
  return 2
}

const turnKey = (message: LlmMessage) => {
  if (message.role === 'assistant' && message.inputMessageId) {
    return message.inputMessageId
  }
  return message.id
}

const turnBounds = (messages: LlmMessage[], key: string) => {
  let min = Number.POSITIVE_INFINITY
  let max = 0
  for (const message of messages) {
    if (turnKey(message) !== key) {
      continue
    }
    const time = message.createdAt
    if (time == null) {
      continue
    }
    if (time < min) {
      min = time
    }
    if (time > max) {
      max = time
    }
  }
  return {
    start: Number.isFinite(min) ? min : 0,
    end: max,
  }
}

export const compareChatMessages = (left: LlmMessage, right: LlmMessage, all: LlmMessage[] = [left, right]) => {
  const leftKey = turnKey(left)
  const rightKey = turnKey(right)
  if (leftKey !== rightKey) {
    const leftTime = turnBounds(all, leftKey)
    const rightTime = turnBounds(all, rightKey)
    if (leftTime.start !== rightTime.start) {
      return leftTime.start - rightTime.start
    }
    if (leftTime.end !== rightTime.end) {
      return leftTime.end - rightTime.end
    }
    return leftKey.localeCompare(rightKey)
  }
  const rank = roleRank(left.role) - roleRank(right.role)
  if (rank !== 0) {
    return rank
  }
  const time = (left.createdAt ?? 0) - (right.createdAt ?? 0)
  if (time !== 0) {
    return time
  }
  return (left.id ?? '').localeCompare(right.id ?? '')
}

export const orderChatMessages = (messages: LlmMessage[]) => {
  if (!messages.length) {
    return []
  }
  return [...messages].sort((left, right) => compareChatMessages(left, right, messages))
}

export const lastAssistantMessage = (messages: LlmMessage[]) => {
  const ordered = orderChatMessages(messages)
  for (let index = ordered.length - 1; index >= 0; index -= 1) {
    if (ordered[index]?.role === 'assistant') {
      return ordered[index]
    }
  }
  return undefined
}
