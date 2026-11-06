import { describe, expect, it, vi } from 'vitest'
import {
  buildRelatedQuestionsSystemPrompt,
  buildRelatedQuestionsTaskPrompt,
  fetchRelatedQuestions,
  parseRelatedQuestionsFromModelText,
} from '@/ai/chat/relatedQuestions'
import type { Llm } from '@/ai/llm/createLlm'

describe('parseRelatedQuestionsFromModelText', () => {
  it('parses a questions object', () => {
    expect(parseRelatedQuestionsFromModelText('{"questions":["One?","Two?","Three?","Four?"]}')).toEqual([
      'One?',
      'Two?',
      'Three?',
    ])
  })

  it('parses a top-level string array', () => {
    expect(parseRelatedQuestionsFromModelText('["Alpha?","Beta?"]')).toEqual(['Alpha?', 'Beta?'])
  })

  it('parses fenced JSON', () => {
    expect(parseRelatedQuestionsFromModelText('```json\n{"questions":["Fenced?"]}\n```')).toEqual(['Fenced?'])
  })

  it('returns an empty list when questions is empty', () => {
    expect(parseRelatedQuestionsFromModelText('{"questions":[]}')).toEqual([])
  })

  it('returns null for invalid payloads', () => {
    expect(parseRelatedQuestionsFromModelText('')).toBeNull()
    expect(parseRelatedQuestionsFromModelText('not json')).toBeNull()
    expect(parseRelatedQuestionsFromModelText('{"questions":"nope"}')).toBeNull()
  })
})

describe('buildRelatedQuestionsTaskPrompt', () => {
  it('asks for JSON questions in the reply language', () => {
    const prompt = buildRelatedQuestionsTaskPrompt({ code: 'zh-Hans', title: '简体中文' })
    expect(prompt).toContain('JSON')
    expect(prompt).toContain('简体中文')
    expect(prompt).toContain('zh-Hans')
  })
})

describe('fetchRelatedQuestions', () => {
  it('uses an extraction system prompt and does not mention tools', () => {
    const prompt = buildRelatedQuestionsSystemPrompt({ code: 'zh-Hans', title: '简体中文' })
    expect(prompt).not.toContain('MUST first call tools')
    expect(prompt).toContain('JSON')
  })

  it('retries without response_format when json_object is rejected', async () => {
    const complete = vi.fn()
      .mockRejectedValueOnce(new Error('response_format is not supported'))
      .mockResolvedValueOnce({ success: true, content: '{"questions":["Retry?"]}' })
    const questions = await fetchRelatedQuestions({
      llm: {
        client: {
          complete,
          cancel: async () => {},
          cancelAll: async () => {},
          resolveModel: async () => ({ platformId: 'p1', model: 'm1', capability: 'text' }),
        },
        modelProvider: {} as Llm['modelProvider'],
      },
      platformId: 'p1',
      model: 'm1',
      history: [
        { role: 'user', content: 'hi' },
        { role: 'assistant', content: 'hello' },
      ],
    })
    expect(questions).toEqual(['Retry?'])
    expect(complete).toHaveBeenCalledTimes(2)
    expect(complete.mock.calls[0][0].body.response_format).toEqual({ type: 'json_object' })
    expect(complete.mock.calls[1][0].body.response_format).toBeUndefined()
  })
})
