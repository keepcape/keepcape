import { Language } from '@foxycape/core/kernal'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ILlmClient, ILlmModelProvider, LlmCompleteCallbacks, LlmCompleteRequest, LlmCompleteResult } from '@/ai/llm'
import {
  AITranslator,
  assembleOutputsById,
  createTranslationOutputsStreamProgress,
  parseAiTranslateResponse,
} from '@/ai/translator'
import {
  TranslateInput,
  TranslateOptions,
  type TranslateProgressItem,
} from '@/services/translator'

const zh = new Language('zh-Hans', 'Chinese Simplified', '简体中文', 'ltr')

const jsonResponse = (outputs: { id: number | string; tgt: string }[]) =>
  JSON.stringify({ outputs })

const extractInputItems = (request: LlmCompleteRequest) => {
  const user = request.messages[1]
  const content = typeof user.content === 'string' ? user.content : ''
  const start = content.lastIndexOf('{"items"')
  return JSON.parse(content.slice(start)) as { items: { id: number; src: string }[] }
}

const createTranslator = (
  complete: (
    request: LlmCompleteRequest,
    callbacks?: LlmCompleteCallbacks,
  ) => Promise<LlmCompleteResult>,
) => {
  const completeMock = vi.fn(complete)
  const getInuseModel = vi.fn(async () => ({ platformId: 'p1', model: 'm1' }))
  const translator = new AITranslator({
    client: {
      complete: completeMock,
      cancel: vi.fn(),
      cancelAll: vi.fn(),
      resolveModel: vi.fn(),
    } as unknown as ILlmClient,
    modelProvider: {
      getInuseModel,
    } as unknown as ILlmModelProvider,
    languages: {
      getLanguages: async () => [zh],
      getLanguage: async () => zh,
    },
  })
  return { translator, completeMock, getInuseModel }
}

describe('parseAiTranslateResponse', () => {
  it('parses minified JSON', () => {
    expect(parseAiTranslateResponse('{"outputs":[{"id":0,"tgt":"你好"}]}')).toEqual({
      outputs: [{ id: 0, tgt: '你好' }],
    })
  })

  it('parses markdown fenced JSON and coerces string ids', () => {
    const content = '```json\n{"outputs":[{"id":"1","tgt":"世界"}]}\n```'
    expect(parseAiTranslateResponse(content)).toEqual({
      outputs: [{ id: 1, tgt: '世界' }],
    })
  })

  it('extracts the outermost JSON object from surrounding noise', () => {
    const content = 'Here you go:\n{"outputs":[{"id":0,"tgt":"ok"}]}\nThanks'
    expect(parseAiTranslateResponse(content)?.outputs).toEqual([{ id: 0, tgt: 'ok' }])
  })

  it('returns null for empty or invalid content', () => {
    expect(parseAiTranslateResponse('')).toBeNull()
    expect(parseAiTranslateResponse('not json')).toBeNull()
    expect(parseAiTranslateResponse('{"foo":1}')).toBeNull()
  })
})

describe('assembleOutputsById', () => {
  it('maps unordered ids back to expected keys', () => {
    const byId = assembleOutputsById(
      [0, 2],
      [
        { id: 2, tgt: '世界' },
        { id: 0, tgt: '你好' },
      ],
    )
    expect(byId.get(0)).toBe('你好')
    expect(byId.get(2)).toBe('世界')
  })

  it('throws on missing ids', () => {
    expect(() => assembleOutputsById([0, 1], [{ id: 0, tgt: 'a' }])).toThrow(/missing \[1\]/)
  })

  it('throws on duplicate ids', () => {
    expect(() =>
      assembleOutputsById(
        [0, 1],
        [
          { id: 0, tgt: 'a' },
          { id: 0, tgt: 'b' },
        ],
      ),
    ).toThrow(/Duplicate translation id: 0/)
  })

  it('ignores extra ids when all expected ids are present', () => {
    const byId = assembleOutputsById(
      [0],
      [
        { id: 0, tgt: 'a' },
        { id: 9, tgt: 'extra' },
      ],
    )
    expect(byId.get(0)).toBe('a')
    expect(byId.get(9)).toBe('extra')
  })
})

describe('createTranslationOutputsStreamProgress', () => {
  it('reports progress as complete output items arrive', () => {
    const events: { p: number; item?: TranslateProgressItem }[] = []
    const { feed, getOutputs } = createTranslationOutputsStreamProgress((p, item) => {
      events.push({ p, item })
    }, 2)

    feed('{"outputs":[{"id":0,"tgt":"a"},{"id":1,"tgt":"b"}]}', true)

    expect(getOutputs()).toEqual([
      { id: 0, tgt: 'a' },
      { id: 1, tgt: 'b' },
    ])
    expect(events.some((e) => e.item?.index === 0 && e.item.translatedContent === 'a')).toBe(true)
    expect(events.some((e) => e.item?.index === 1 && e.item.translatedContent === 'b')).toBe(true)
    expect(events.at(-1)?.p).toBe(1)
  })
})

describe('AITranslator', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('returns aligned empty outputs without calling the LLM', async () => {
    const { translator, completeMock } = createTranslator(async () => ({
      success: true,
      content: '',
    }))
    const result = await translator.translate('zh-Hans', [])
    expect(result.outputs).toEqual([])
    expect(result.type).toBe('ai')
    expect(completeMock).not.toHaveBeenCalled()

    const blanks = await translator.translate('zh-Hans', ['', '  ', '\n'])
    expect(blanks.outputs).toHaveLength(3)
    expect(blanks.outputs.every((o) => o.translatedContent === '')).toBe(true)
    expect(completeMock).not.toHaveBeenCalled()
  })

  it('keeps original length when a middle slot is empty', async () => {
    const { translator, completeMock } = createTranslator(async (request) => {
      const items = extractInputItems(request)
      expect(items.items.map((x) => x.id)).toEqual([0, 2])
      return {
        success: true,
        content: jsonResponse([
          { id: 0, tgt: '你好' },
          { id: 2, tgt: '世界' },
        ]),
      }
    })

    const result = await translator.translate('zh-Hans', ['Hello', '', 'World'])
    expect(result.outputs).toHaveLength(3)
    expect(result.outputs.map((o) => o.translatedContent)).toEqual(['你好', '', '世界'])
    expect(completeMock).toHaveBeenCalledOnce()
  })

  it('aligns unordered ids to the original source order', async () => {
    const { translator } = createTranslator(async () => ({
      success: true,
      content: jsonResponse([
        { id: 2, tgt: '世界' },
        { id: 0, tgt: '你好' },
      ]),
    }))

    const result = await translator.translate('zh-Hans', ['Hello', '', 'World'])
    expect(result.outputs.map((o) => o.translatedContent)).toEqual(['你好', '', '世界'])
  })

  it('throws when an expected id is missing', async () => {
    const { translator } = createTranslator(async () => ({
      success: true,
      content: jsonResponse([{ id: 0, tgt: '你好' }]),
    }))
    await expect(translator.translate('zh-Hans', ['Hello', 'World'])).rejects.toThrow(
      /missing \[1\]/,
    )
  })

  it('throws on duplicate ids', async () => {
    const { translator } = createTranslator(async () => ({
      success: true,
      content: jsonResponse([
        { id: 0, tgt: 'a' },
        { id: 0, tgt: 'b' },
      ]),
    }))
    await expect(translator.translate('zh-Hans', ['Hello', 'World'])).rejects.toThrow(
      /Duplicate translation id: 0/,
    )
  })

  it('parses markdown-wrapped JSON', async () => {
    const { translator } = createTranslator(async () => ({
      success: true,
      content: '```json\n{"outputs":[{"id":0,"tgt":"你好"}]}\n```',
    }))
    const result = await translator.translate('zh-Hans', ['Hello'])
    expect(result.outputs[0].translatedContent).toBe('你好')
  })

  it('retries empty translations when the empty ratio is at most 10%', async () => {
    const texts = Array.from({ length: 10 }, (_, i) => `t${i}`)
    let calls = 0
    const { translator, completeMock } = createTranslator(async (request) => {
      calls += 1
      if (calls === 1) {
        return {
          success: true,
          content: jsonResponse(texts.map((_, id) => ({ id, tgt: id === 3 ? '' : `out${id}` }))),
        }
      }
      const items = extractInputItems(request)
      expect(items.items).toHaveLength(1)
      expect(items.items[0].src).toBe('t3')
      return { success: true, content: jsonResponse([{ id: 0, tgt: '重试' }]) }
    })

    const result = await translator.translate('zh-Hans', texts)
    expect(completeMock).toHaveBeenCalledTimes(2)
    expect(result.outputs[3].translatedContent).toBe('重试')
    expect(result.outputs.filter((o) => !o.translatedContent).length).toBe(0)
  })

  it('does not retry when empty ratio exceeds 10%', async () => {
    const texts = Array.from({ length: 10 }, (_, i) => `t${i}`)
    const { translator, completeMock } = createTranslator(async () => ({
      success: true,
      content: jsonResponse(texts.map((_, id) => ({ id, tgt: id < 2 ? '' : `out${id}` }))),
    }))
    await expect(translator.translate('zh-Hans', texts)).rejects.toThrow(/empty outputs/)
    expect(completeMock).toHaveBeenCalledOnce()
  })

  it('sends purpose and system+user messages, and leaves thinking on unless quality is low', async () => {
    const { translator, completeMock, getInuseModel } = createTranslator(async () => ({
      success: true,
      content: jsonResponse([{ id: 0, tgt: '你好' }]),
    }))
    const options = new TranslateOptions()
    options.translationHint = 'literary tone'
    const result = await translator.translate('zh-Hans', ['Hello'], options)
    expect(getInuseModel).toHaveBeenCalledOnce()
    expect(result.platformId).toBe('p1')
    expect(result.model).toBe('m1')

    const request = completeMock.mock.calls[0][0] as LlmCompleteRequest
    expect(request.purpose).toBe('translate')
    expect(request.messages[0]).toMatchObject({ role: 'system' })
    expect(request.messages[1]).toMatchObject({ role: 'user' })
    expect(request.body?.enable_thinking).toBeUndefined()
    expect(request.body?.stream).toBe(false)
    expect(request.body?.response_format).toEqual({ type: 'json_object' })
    expect(String(request.messages[0].content)).toContain('literary tone')
    expect(request.messages[1].content).toBe(JSON.stringify({ items: [{ id: 0, src: 'Hello' }] }))
  })

  it('puts locked glossary names in a hard-constraint prompt block', async () => {
    const { translator, completeMock } = createTranslator(async () => ({
      success: true,
      content: jsonResponse([{ id: 0, tgt: '哈利走进了霍格沃茨' }]),
    }))
    const options = new TranslateOptions()
    options.translationGlossary = 'Harry → 哈利\nHogwarts → 霍格沃茨'
    await translator.translate('zh-Hans', ['Harry entered Hogwarts'], options)
    const request = completeMock.mock.calls[0][0] as LlmCompleteRequest
    const system = String(request.messages[0].content)
    expect(system).toContain('Locked terminology (HARD CONSTRAINT)')
    expect(system).toContain('Harry → 哈利')
    expect(system).toContain('Hogwarts → 霍格沃茨')
  })

  it('keeps thinking enabled for high quality and uses the provided model', async () => {
    const { translator, completeMock, getInuseModel } = createTranslator(async () => ({
      success: true,
      content: jsonResponse([{ id: 0, tgt: '你好' }]),
    }))
    const options = new TranslateOptions()
    options.quality = 'high'
    options.platformId = 'custom'
    options.model = 'gpt-x'
    await translator.translate('zh-Hans', ['Hello'], options)
    expect(getInuseModel).not.toHaveBeenCalled()
    const request = completeMock.mock.calls[0][0] as LlmCompleteRequest
    expect(request.platformId).toBe('custom')
    expect(request.model).toBe('gpt-x')
    expect(request.body?.enable_thinking).toBeUndefined()
    expect(request.quality).toBe('high')

    options.quality = 'low'
    await translator.translate('zh-Hans', ['Hello'], options)
    const lowRequest = completeMock.mock.calls[1][0] as LlmCompleteRequest
    expect(lowRequest.body?.enable_thinking).toBe(false)
  })

  it('reports stream progress from onChunk and falls back to streamed items when final JSON is invalid', async () => {
    const progress: { p: number; item?: TranslateProgressItem }[] = []
    const { translator } = createTranslator(async (_request, callbacks) => {
      const json = jsonResponse([{ id: 0, tgt: '你好' }])
      await callbacks?.onChunk?.({ chunk: {}, content: json, done: true })
      return { success: true, content: 'not json' }
    })

    const result = await translator.translate('zh-Hans', ['Hello'], undefined, (p, item) => {
      progress.push({ p, item })
    })
    expect(result.outputs[0].translatedContent).toBe('你好')
    expect(progress.some((e) => e.item?.translatedContent === '你好')).toBe(true)
    expect(progress[0]?.p).toBe(0)
    expect(progress.at(-1)?.p).toBe(1)
  })

  it('translateTo delegates to translate', async () => {
    const { translator } = createTranslator(async () => ({
      success: true,
      content: jsonResponse([{ id: 0, tgt: '你好' }]),
    }))
    const input = new TranslateInput()
    input.to = 'zh-Hans'
    input.texts = ['Hello']
    const result = await translator.translateTo(input)
    expect(result.outputs[0].translatedContent).toBe('你好')
  })

  it('throws AbortError when already aborted', async () => {
    const { translator, completeMock } = createTranslator(async () => ({
      success: true,
      content: jsonResponse([{ id: 0, tgt: '你好' }]),
    }))
    const abortController = new AbortController()
    abortController.abort()
    await expect(
      translator.translate('zh-Hans', ['Hello'], undefined, undefined, abortController),
    ).rejects.toMatchObject({ name: 'AbortError' })
    expect(completeMock).not.toHaveBeenCalled()
  })
})
