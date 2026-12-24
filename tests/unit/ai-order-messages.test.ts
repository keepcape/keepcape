import { describe, expect, it } from 'vitest'
import { compareChatMessages, lastAssistantMessage, orderChatMessages } from '@/storage/models/llmChat'
import type { LlmMessage } from '@/ai/chat/types'

const message = (overrides: Partial<LlmMessage>): LlmMessage => ({
  id: 'm',
  chatId: 'c',
  createdAt: 1,
  role: 'user',
  input: '',
  content: '',
  ...overrides,
})

describe('orderChatMessages', () => {
  it('orders by turn time and keeps a user before its assistant', () => {
    const user = message({ id: 'u', role: 'user', createdAt: 20 })
    const assistant = message({ id: 'a', role: 'assistant', createdAt: 10, inputMessageId: 'u' })
    expect(orderChatMessages([assistant, user]).map((item) => item.id)).toEqual(['u', 'a'])
  })

  it('keeps the user before its assistant when createdAt ties', () => {
    const user = message({ id: 'zzz-user', role: 'user', createdAt: 10 })
    const assistant = message({
      id: 'aaa-assistant',
      role: 'assistant',
      createdAt: 10,
      inputMessageId: 'zzz-user',
    })
    expect([assistant, user].sort((left, right) => compareChatMessages(left, right, [assistant, user])).map((item) => item.role)).toEqual([
      'user',
      'assistant',
    ])
    expect(orderChatMessages([assistant, user]).map((item) => item.role)).toEqual(['user', 'assistant'])
  })

  it('orders later turns after earlier ones even if ids sort the other way', () => {
    const firstUser = message({ id: 'u2', role: 'user', createdAt: 1 })
    const firstAssistant = message({ id: 'a2', role: 'assistant', createdAt: 2, inputMessageId: 'u2' })
    const secondUser = message({ id: 'u1', role: 'user', createdAt: 3 })
    const secondAssistant = message({ id: 'a1', role: 'assistant', createdAt: 4, inputMessageId: 'u1' })
    expect(
      orderChatMessages([secondAssistant, firstAssistant, secondUser, firstUser]).map((item) => item.id),
    ).toEqual(['u2', 'a2', 'u1', 'a1'])
  })

  it('finds the last assistant even when a user is last', () => {
    const user = message({ id: 'u', role: 'user', createdAt: 1 })
    const assistant = message({ id: 'a', role: 'assistant', createdAt: 2, inputMessageId: 'u', state: 'done' })
    const nextUser = message({ id: 'u2', role: 'user', createdAt: 3 })
    expect(lastAssistantMessage([user, assistant, nextUser])?.id).toBe('a')
  })

  it('finds the last assistant after reordering reversed storage rows', () => {
    const firstUser = message({ id: 'u1', role: 'user', createdAt: 1 })
    const firstAssistant = message({ id: 'a1', role: 'assistant', createdAt: 2, inputMessageId: 'u1' })
    const secondUser = message({ id: 'u2', role: 'user', createdAt: 3 })
    const secondAssistant = message({ id: 'a2', role: 'assistant', createdAt: 4, inputMessageId: 'u2' })
    expect(lastAssistantMessage([secondAssistant, firstAssistant, secondUser, firstUser])?.id).toBe('a2')
  })
})
