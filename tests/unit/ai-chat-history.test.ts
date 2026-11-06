import { describe, expect, it } from 'vitest'
import { dropConsecutiveUserMessages, messagesToChatHistory } from '@/ai/chat/chatHistory'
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

describe('messagesToChatHistory', () => {
  it('emits completed user/assistant pairs in turn order', () => {
    const history = messagesToChatHistory([
      message({
        id: 'a1',
        role: 'assistant',
        createdAt: 2,
        inputMessageId: 'u1',
        input: 'Why did he last?',
        content: 'Because of will.',
        state: 'done',
      }),
      message({ id: 'u1', role: 'user', createdAt: 1, input: 'Why did he last?', state: 'done' }),
      message({ id: 'u2', role: 'user', createdAt: 3, input: 'Literary value?', state: 'done' }),
      message({
        id: 'a2',
        role: 'assistant',
        createdAt: 4,
        inputMessageId: 'u2',
        input: 'Literary value?',
        content: 'It is a parable.',
        state: 'done',
      }),
    ])
    expect(history.map((item) => [item.role, item.content])).toEqual([
      ['user', 'Why did he last?'],
      ['assistant', 'Because of will.'],
      ['user', 'Literary value?'],
      ['assistant', 'It is a parable.'],
    ])
  })

  it('uses assistant.content when contents is only a tool trace', () => {
    const history = messagesToChatHistory([
      message({ id: 'u1', role: 'user', createdAt: 1, input: 'Why did he last?', state: 'done' }),
      message({
        id: 'a1',
        role: 'assistant',
        createdAt: 2,
        inputMessageId: 'u1',
        input: 'Why did he last?',
        content: 'Because of will.',
        state: 'done',
        contents: [
          {
            type: 'assistant',
            content: '',
            tool_calls: [{ id: 'c1', type: 'function', function: { name: 'search', arguments: '{}' } }],
          },
          { type: 'tool', tool_call_id: 'c1', content: 'hits' },
        ],
      }),
    ])
    expect(history.map((item) => item.role)).toEqual(['user', 'assistant'])
    expect(history[1]?.content).toBe('Because of will.')
  })

  it('keeps history text but drops images from earlier user turns', () => {
    const history = messagesToChatHistory([
      message({
        id: 'u1',
        role: 'user',
        createdAt: 1,
        input: [
          { type: 'text', text: 'what is this' },
          { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } },
        ],
        state: 'done',
      }),
      message({
        id: 'a1',
        role: 'assistant',
        createdAt: 2,
        inputMessageId: 'u1',
        input: 'what is this',
        content: 'A cat.',
        state: 'done',
      }),
    ])
    expect(history).toEqual([
      { role: 'user', content: 'what is this' },
      { role: 'assistant', content: 'A cat.' },
    ])
  })

  it('skips a user with no completed assistant so the next prompt is not user-user', () => {
    const history = messagesToChatHistory([
      message({ id: 'u1', role: 'user', createdAt: 1, input: 'Why did he last?', state: 'done' }),
      message({
        id: 'a1',
        role: 'assistant',
        createdAt: 2,
        inputMessageId: 'u1',
        input: 'Why did he last?',
        content: '',
        state: 'generating',
      }),
      message({ id: 'u2', role: 'user', createdAt: 3, input: 'Literary value?', state: 'done' }),
    ])
    expect(history).toEqual([])
    expect(dropConsecutiveUserMessages([...history, { role: 'user', content: 'Literary value?' }]).map((item) => item.role)).toEqual([
      'user',
    ])
  })
})

describe('dropConsecutiveUserMessages', () => {
  it('keeps the later user when two user turns are adjacent', () => {
    expect(
      dropConsecutiveUserMessages([
        { role: 'user', content: 'Why did he last?' },
        { role: 'user', content: 'Literary value?' },
      ]).map((item) => item.content),
    ).toEqual(['Literary value?'])
  })
})
