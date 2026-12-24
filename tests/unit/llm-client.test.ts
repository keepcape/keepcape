import type { IEventEmitter, ILocale } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IApiClient } from '@/api/IApiClient'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { AiQuota, IAccount } from '@/account'
import type { User } from '@/user/types'
import { reactive } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { AiErrorThrower } from '@/ai/llm/AiErrorThrower'
import { LlmClient } from '@/ai/llm/LlmClient'
import { DefaultOfficialModelName, DefaultOfficialPlatformId } from '@/ai/llm/model/ILlmModelProvider'
import { LlmModelProvider } from '@/ai/llm/model/LlmModelProvider'
import { contentPartsToChatParams } from '@/ai/llm/contentPartsToChatParams'
import { detectModelCapability } from '@/ai/llm/ILlmClient'
import { isBlockedFinishReason } from '@/ai/llm/contentFilter'
import { CustomError } from '@/lib/error'
import { beginAiQuotaNoticeCycle, consumePendingAiQuotaNotice, consumePendingLoginRequest, setCurrentUser } from '../testUserSession'
import type { LlmDeps } from '@/ai/llm/types'
import { getHostContext } from '@/hostContext'

const { createMock } = vi.hoisted(() => ({
  createMock: vi.fn(),
}))

vi.mock('openai', () => {
  class MockOpenAI {
    apiKey = ''
    baseURL = ''
    maxRetries = 0
    chat = {
      completions: {
        create: createMock,
      },
    }
  }
  return { default: MockOpenAI }
})

class MemoryKVStorage implements IKVStorage {
  private readonly tables = new Map<string, Map<string, unknown>>()

  private table(name: string) {
    let current = this.tables.get(name)
    if (!current) {
      current = new Map()
      this.tables.set(name, current)
    }
    return current
  }

  async get<T>(tableName: string, key: string) {
    return this.table(tableName).get(key) as T
  }

  async find<T>() {
    return undefined as T
  }

  async filter<T>() {
    return [] as T[]
  }

  async getAll<T>(tableName: string) {
    return new Map(this.table(tableName)) as Map<string, T>
  }

  async set<T>(tableName: string, key: string, content: T) {
    this.table(tableName).set(key, content)
  }

  async count(tableName: string) {
    return this.table(tableName).size
  }

  async delete(tableName: string, key: string) {
    this.table(tableName).delete(key)
  }

  async dropTable(tableName: string) {
    this.tables.delete(tableName)
  }

  async getTableNames() {
    return [...this.tables.keys()]
  }
}

const events: Pick<IEventEmitter, 'emit'> = {
  emit: () => false,
}

const createLlm = (deps: LlmDeps, emitter: Pick<IEventEmitter, 'emit'>) => {
  const errorThrower = new AiErrorThrower(emitter)
  const modelProvider = new LlmModelProvider(
    { kv: deps.kv, account: deps.account, locale: deps.locale, isLoggedIn: deps.isLoggedIn },
    errorThrower,
    emitter,
  )
  const client = new LlmClient(deps, modelProvider, errorThrower, emitter)
  return { client, modelProvider }
}

const usage = { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 }

const createStream = (chunks: unknown[]) => {
  const controller = {
    signal: { aborted: false },
    abort: vi.fn(),
  }
  controller.abort.mockImplementation(() => {
    controller.signal.aborted = true
  })
  return {
    controller,
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) {
        if (controller.signal.aborted) {
          return
        }
        yield chunk
      }
    },
  }
}

const createDeps = (): LlmDeps => {
  const apiClient: IApiClient = {
    post: async () => ({}),
    get: async () => ({}),
    sign: async () => ({}),
    setEnsureDeviceRegistered: () => undefined,
    httpClient: {
      get: async () => ({}),
      post: async () => ({}),
      getConfig: async (_urls, defaultValue) => defaultValue,
    } as IHttpClient,
    apiSettings: {
      endPoint: 'https://gw.test.example',
      appId: '2',
      appVersion: '1.0.0',
      getSecret: async () => '',
    },
  }
  const account = {
    getUser: async () => ({ availableAITokenCount: 1000, accessToken: 'access-token' }) as User,
  } as IAccount
  const aiQuota = {
    updateAvailableAITokenCount: vi.fn(async () => {}),
    markExhausted: vi.fn(async () => {}),
  } as unknown as AiQuota
  const locale: ILocale = {
    getText: (_key, fallback) => fallback,
    onLanguageChange: () => () => undefined,
    changeLanguage: async () => undefined,
    getCurrentLanguage: () => 'en',
    getSupportedLanguages: () => [],
    dispose: async () => undefined,
  }
  return {
    apiClient,
    account,
    aiQuota,
    kv: new MemoryKVStorage(),
    locale,
    isLoggedIn: () => getHostContext().services.userSession.isLoggedIn(),
  }
}

describe('contentPartsToChatParams', () => {
  it('keeps only user and assistant text by default', () => {
    const messages = contentPartsToChatParams([
      { type: 'user', content: 'hi' },
      { type: 'assistant', content: 'hello', tool_calls: [{ id: 'c1', type: 'function', function: { name: 'x', arguments: '{}' } }] },
      { type: 'tool', tool_call_id: 'c1', content: 'tool-out' },
    ])
    expect(messages).toEqual([
      { role: 'user', content: 'hi' },
      { role: 'assistant', content: 'hello' },
    ])
  })

  it('keeps tool traces when includeToolTrace is true', () => {
    const messages = contentPartsToChatParams(
      [
        { type: 'assistant', content: null, tool_calls: [{ id: 'c1', type: 'function', function: { name: 'x', arguments: '{}' } }] },
        { type: 'tool', tool_call_id: 'c1', content: 'tool-out', name: 'x' },
      ],
      { includeToolTrace: true },
    )
    expect(messages).toHaveLength(2)
    expect(messages[0]).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'c1' }] })
    expect(messages[1]).toMatchObject({ role: 'tool', tool_call_id: 'c1', content: 'tool-out' })
  })

  it('keeps only text from user history and drops prior image_url parts', () => {
    const parts = [
      { type: 'text' as const, text: 'what is this' },
      { type: 'image_url' as const, image_url: { url: 'data:image/png;base64,abc' } },
    ]
    const messages = contentPartsToChatParams([{ type: 'user', content: parts }])
    expect(messages).toEqual([{ role: 'user', content: 'what is this' }])
  })
})

describe('detectModelCapability', () => {
  it('defaults to text', () => {
    expect(detectModelCapability('hello')).toBe('text')
  })

  it('detects image as vision with priority over multimodal', () => {
    expect(
      detectModelCapability([{ type: 'image_url', image_url: { url: 'https://example.com/a.png' } }]),
    ).toBe('vision')
    expect(
      detectModelCapability(
        [
          { type: 'image_url', image_url: { url: 'https://example.com/a.png' } },
          { type: 'input_audio', input_audio: { data: 'abc', format: 'wav' } },
        ],
      ),
    ).toBe('vision')
  })

  it('detects image in messages as vision', () => {
    expect(
      detectModelCapability(undefined, [
        { role: 'user', content: [{ type: 'image_url', image_url: { url: 'https://example.com/a.png' } }] },
      ]),
    ).toBe('vision')
  })

  it('ignores earlier images when the current input is text', () => {
    expect(
      detectModelCapability('and then?', [
        {
          role: 'user',
          content: [{ type: 'image_url', image_url: { url: 'https://example.com/a.png' } }],
        },
        { role: 'assistant', content: 'a cat' },
        { role: 'user', content: 'and then?' },
      ]),
    ).toBe('text')
  })

  it('uses only the latest user message when input is omitted', () => {
    expect(
      detectModelCapability(undefined, [
        {
          role: 'user',
          content: [{ type: 'image_url', image_url: { url: 'https://example.com/a.png' } }],
        },
        { role: 'assistant', content: 'a cat' },
        { role: 'user', content: 'and then?' },
      ]),
    ).toBe('text')
  })

  it('detects audio as multimodal', () => {
    expect(
      detectModelCapability([{ type: 'input_audio', input_audio: { data: 'abc', format: 'wav' } }]),
    ).toBe('multimodal')
  })
})

describe('isBlockedFinishReason', () => {
  it('matches provider spellings and ignores ordinary stop reasons', () => {
    expect(isBlockedFinishReason('content-filter')).toBe(true)
    expect(isBlockedFinishReason(' Content Filter ')).toBe(true)
    expect(isBlockedFinishReason('sensitive')).toBe(true)
    expect(isBlockedFinishReason('SAFETY')).toBe(true)
    expect(isBlockedFinishReason('guardrail-intervened')).toBe(true)
    expect(isBlockedFinishReason('stop')).toBe(false)
    expect(isBlockedFinishReason('length')).toBe(false)
    expect(isBlockedFinishReason('error')).toBe(false)
    expect(isBlockedFinishReason(undefined)).toBe(false)
  })
})

const signedInUser = (): User =>
  ({
    accessToken: 'token',
    refreshToken: 'refresh',
    accessTokenExpirationTime: new Date(Date.now() + 60_000),
    refreshTokenExpirationTime: new Date(Date.now() + 60_000),
  }) as User

describe('LlmClient.complete', () => {
  beforeEach(() => {
    createMock.mockReset()
    beginAiQuotaNoticeCycle()
    consumePendingLoginRequest()
    consumePendingAiQuotaNotice()
    setCurrentUser(undefined)
  })

  it('concatenates streamed content', async () => {
    createMock.mockResolvedValue(
      createStream([
        { id: 'req-1', choices: [{ delta: { content: 'Hello' } }] },
        { id: 'req-1', choices: [{ delta: { content: ' world' }, finish_reason: 'stop' }] },
        { id: 'req-1', usage },
      ]),
    )
    const { client } = await createLlm(createDeps(), events)
    const chunks: string[] = []
    const result = await client.complete(
      {
        taskId: 't1',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'hi' }],
      },
      {
        onChunk: async (event) => {
          if (event.content) {
            chunks.push(event.content)
          }
        },
      },
    )
    expect(result.success).toBe(true)
    expect(result.content).toBe('Hello world')
    expect(result.finishReason).toBe('stop')
    expect(result.usage?.prompt_tokens).toBe(12)
    expect(chunks.at(-1)).toBe('Hello world')
    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('replaces streamed content when finish_reason is content_filter', async () => {
    const reason = 'The request was rejected because it was considered high risk'
    createMock.mockResolvedValue(
      createStream([
        {
          id: 'req-1',
          choices: [{
            delta: {
              content: 'partial answer',
              reasoning_content: 'thinking',
              tool_calls: [{ index: 0, id: 'call_1', function: { name: 'search', arguments: '{}' } }],
            },
          }],
        },
        {
          id: 'req-1',
          choices: [{ delta: { content: reason }, finish_reason: 'content_filter' }],
        },
        { id: 'req-1', choices: [{ delta: { content: ' more' } }] },
        { id: 'req-1', usage },
      ]),
    )
    const { client } = await createLlm(createDeps(), events)
    const chunks: string[] = []
    const result = await client.complete(
      {
        taskId: 't-filter',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'hi' }],
      },
      {
        onChunk: async (event) => {
          if (event.content) {
            chunks.push(event.content)
          }
        },
      },
    )
    expect(result.success).toBe(true)
    expect(result.content).toBe(reason)
    expect(result.reasoningContent).toBe('')
    expect(result.tool_calls).toBeUndefined()
    expect(result.finishReason).toBe('content_filter')
    expect(chunks).toContain('partial answer')
    expect(chunks.at(-1)).toBe(reason)
    expect(result.content).not.toContain('partial')
    expect(result.content).not.toContain('more')
  })

  it('uses a fallback when a blocked finish reason has no explanation', async () => {
    createMock.mockResolvedValue(
      createStream([
        { id: 'req-1', choices: [{ delta: { content: 'partial', reasoning_content: 'hidden' } }] },
        { id: 'req-1', choices: [{ delta: {}, finish_reason: 'content_filter' }] },
        { id: 'req-1', usage },
      ]),
    )
    const { client } = await createLlm(createDeps(), events)
    const result = await client.complete({
      taskId: 't-filter-empty',
      platformId: DefaultOfficialPlatformId,
      model: DefaultOfficialModelName,
      messages: [{ role: 'user', content: 'hi' }],
    })
    expect(result.content).toBe('The request was rejected because it was considered high risk')
    expect(result.reasoningContent).toBe('')
    expect(result.finishReason).toBe('content_filter')
  })

  it.each(['sensitive', 'SAFETY'])('clears the reply for blocked finish reason %s', async (finishReason) => {
    createMock.mockResolvedValue(
      createStream([
        { id: 'req-1', choices: [{ delta: { content: 'partial' } }] },
        { id: 'req-1', choices: [{ delta: { content: 'blocked by provider' }, finish_reason: finishReason }] },
        { id: 'req-1', usage },
      ]),
    )
    const { client } = await createLlm(createDeps(), events)
    const result = await client.complete({
      taskId: `t-filter-${finishReason}`,
      platformId: DefaultOfficialPlatformId,
      model: DefaultOfficialModelName,
      messages: [{ role: 'user', content: 'hi' }],
    })
    expect(result.content).toBe('blocked by provider')
    expect(result.finishReason).toBe(finishReason)
    expect(result.reasoningContent).toBe('')
  })

  it('does not retry when a blocked reply has no usage', async () => {
    createMock.mockResolvedValue(
      createStream([
        { id: 'req-1', choices: [{ delta: { content: 'nope' }, finish_reason: 'content_filter' }] },
      ]),
    )
    const { client } = await createLlm(createDeps(), events)
    const result = await client.complete({
      taskId: 't-filter-no-usage',
      platformId: DefaultOfficialPlatformId,
      model: DefaultOfficialModelName,
      messages: [{ role: 'user', content: 'hi' }],
    })
    expect(result.success).toBe(true)
    expect(result.content).toBe('nope')
    expect(createMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the provider message for a non-stream content filter', async () => {
    createMock.mockResolvedValue({
      id: 'req-1',
      choices: [{
        finish_reason: 'content_filter',
        message: {
          content: 'The request was rejected because it was considered high risk',
          reasoning_content: 'hidden',
          tool_calls: [{ id: 'call_1', type: 'function', function: { name: 'search', arguments: '{}' } }],
        },
      }],
      usage,
    })
    const { client } = await createLlm(createDeps(), events)
    const result = await client.complete({
      taskId: 't-filter-json',
      platformId: DefaultOfficialPlatformId,
      model: DefaultOfficialModelName,
      messages: [{ role: 'user', content: 'hi' }],
      body: { stream: false },
    })
    expect(result.content).toBe('The request was rejected because it was considered high risk')
    expect(result.reasoningContent).toBe('')
    expect(result.tool_calls).toBeUndefined()
  })

  it('sends purpose=vision when the chat messages contain an image', async () => {
    createMock.mockResolvedValue(
      createStream([
        { id: 'req-v', choices: [{ delta: { content: 'a cat' }, finish_reason: 'stop' }] },
        { id: 'req-v', usage },
      ]),
    )
    const { client } = await createLlm(createDeps(), events)
    await client.complete({
      taskId: 't-vision',
      platformId: DefaultOfficialPlatformId,
      model: DefaultOfficialModelName,
      purpose: 'chat',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'what is this' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } },
          ],
        },
      ],
    })
    expect(createMock).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        headers: expect.objectContaining({ purpose: 'vision' }),
      }),
    )
  })

  it('keeps purpose=chat when only an earlier turn contains an image', async () => {
    createMock.mockResolvedValue(
      createStream([
        { id: 'req-text', choices: [{ delta: { content: 'ok' }, finish_reason: 'stop' }] },
        { id: 'req-text', usage },
      ]),
    )
    const { client } = await createLlm(createDeps(), events)
    await client.complete({
      taskId: 't-follow-up',
      platformId: DefaultOfficialPlatformId,
      model: DefaultOfficialModelName,
      purpose: 'chat',
      messages: [
        {
          role: 'user',
          content: [
            { type: 'text', text: 'what is this' },
            { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } },
          ],
        },
        { role: 'assistant', content: 'a cat' },
        { role: 'user', content: 'and then?' },
      ],
    })
    expect(createMock).toHaveBeenCalledWith(
      expect.any(Object),
      expect.objectContaining({
        headers: expect.objectContaining({ purpose: 'chat' }),
      }),
    )
  })

  it('runs one tool round trip then returns the final answer', async () => {
    const executeToolCall = vi.fn(async () => 'tool-result')
    createMock
      .mockResolvedValueOnce(
        createStream([
          {
            id: 'req-1',
            choices: [
              {
                delta: {
                  tool_calls: [{ index: 0, id: 'call_1', function: { name: 'search', arguments: '{"q":' } }],
                },
              },
            ],
          },
          {
            id: 'req-1',
            choices: [
              {
                delta: { tool_calls: [{ index: 0, function: { arguments: '"n"}' } }] },
                finish_reason: 'tool_calls',
              },
            ],
          },
          { id: 'req-1', usage },
        ]),
      )
      .mockResolvedValueOnce(
        createStream([
          { id: 'req-2', choices: [{ delta: { content: 'done' }, finish_reason: 'stop' }] },
          { id: 'req-2', usage },
        ]),
      )

    const { client } = await createLlm(createDeps(), events)
    const result = await client.complete(
      {
        taskId: 't2',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'search it' }],
      },
      { executeToolCall },
    )

    expect(executeToolCall).toHaveBeenCalledTimes(1)
    expect(executeToolCall.mock.calls[0][0]).toMatchObject({
      id: 'call_1',
      function: { name: 'search', arguments: '{"q":"n"}' },
    })
    expect(result.content).toBe('done')
    expect(result.contents?.some((part) => part.type === 'tool')).toBe(true)
    expect(createMock).toHaveBeenCalledTimes(2)
  })

  it('requires a tool call on the first round when tools are attached', async () => {
    const executeToolCall = vi.fn(async () => 'excerpt [1]')
    const toolChoices: unknown[] = []
    const answerBodies: Array<{ tools?: unknown; messages?: Array<{ role?: string; content?: unknown }> }> = []
    const streams = [
      createStream([
        {
          id: 'req-1',
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_1',
                    function: { name: 'get_related_segment_summaries', arguments: '{"question":"q"}' },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        },
        { id: 'req-1', usage },
      ]),
      createStream([
        { id: 'req-2', choices: [{ delta: { content: 'done' }, finish_reason: 'stop' }] },
        { id: 'req-2', usage },
      ]),
    ]
    createMock.mockImplementation(async (body: {
      tool_choice?: unknown
      tools?: unknown
      messages?: Array<{ role?: string; content?: unknown }>
    }) => {
      toolChoices.push(body.tool_choice)
      if (toolChoices.length > 1) {
        answerBodies.push({ tools: body.tools, messages: body.messages })
      }
      return streams.shift()
    })

    const { client } = await createLlm(createDeps(), events)
    const result = await client.complete(
      {
        taskId: 't-tool-choice',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'search it' }],
        body: {
          tools: [
            {
              type: 'function',
              function: {
                name: 'get_related_segment_summaries',
                parameters: { type: 'object', properties: {} },
              },
            },
          ],
        },
      },
      { executeToolCall },
    )

    expect(result.content).toBe('done')
    expect(toolChoices[0]).toBe('required')
    expect(toolChoices[1]).toBeUndefined()
    expect(answerBodies[0]?.tools).toBeUndefined()
    expect(answerBodies[0]?.messages?.filter((message) => message.role === 'system')).toEqual([
      expect.objectContaining({
        content: expect.stringContaining('Reply to the user in prose now'),
      }),
    ])
    expect(executeToolCall).toHaveBeenCalledTimes(1)
  })

  it('stops after one tool round when the model keeps requesting tools', async () => {
    const executeToolCall = vi.fn(async () => 'excerpt [1]')
    const calls: Array<{ toolChoice?: unknown; hasTools: boolean }> = []
    const toolCallChunk = (id: string, content?: string) =>
      createStream([
        {
          id,
          choices: [
            {
              delta: {
                ...(content ? { content } : {}),
                tool_calls: [
                  {
                    index: 0,
                    id,
                    function: { name: 'get_related_segment_summaries', arguments: '{"question":"q"}' },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        },
        { id, usage },
      ])
    const streams = [
      toolCallChunk('call_1'),
      toolCallChunk('call_2'),
      toolCallChunk('call_3', 'from the book'),
    ]
    createMock.mockImplementation(async (body: { tool_choice?: unknown; tools?: unknown }) => {
      calls.push({ toolChoice: body.tool_choice, hasTools: Array.isArray(body.tools) && body.tools.length > 0 })
      return streams.shift()
    })

    const { client } = await createLlm(createDeps(), events)
    const result = await client.complete(
      {
        taskId: 't-tool-loop',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'search it' }],
        body: {
          tools: [
            {
              type: 'function',
              function: {
                name: 'get_related_segment_summaries',
                parameters: { type: 'object', properties: {} },
              },
            },
          ],
        },
      },
      { executeToolCall },
    )

    expect(result.content).toBe('from the book')
    expect(executeToolCall).toHaveBeenCalledTimes(1)
    expect(calls).toEqual([
      { toolChoice: 'required', hasTools: true },
      { toolChoice: undefined, hasTools: false },
      { toolChoice: undefined, hasTools: false },
    ])
  })

  it('drops answer-round tool-call markup and asks once more for prose', async () => {
    const executeToolCall = vi.fn(async () => 'excerpt [1]')
    const streamed: string[] = []
    const markup =
      '<tool_call><function=get_related_segment_summaries><parameter=query>jewel pocket</parameter></function></tool_call>'
    const toolCallChunk = (id: string) =>
      createStream([
        {
          id,
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id,
                    function: { name: 'get_related_segment_summaries', arguments: '{"query":"jewel"}' },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        },
        { id, usage },
      ])
    const streams = [
      toolCallChunk('call_1'),
      createStream([
        { id: 'req-xml', choices: [{ delta: { content: '<tool_call>' } }] },
        { id: 'req-xml', choices: [{ delta: { content: markup.slice('<tool_call>'.length) }, finish_reason: 'stop' }] },
        { id: 'req-xml', usage },
      ]),
      createStream([
        { id: 'req-prose', choices: [{ delta: { content: 'plain answer' }, finish_reason: 'stop' }] },
        { id: 'req-prose', usage },
      ]),
    ]
    createMock.mockImplementation(async () => streams.shift())

    const { client } = await createLlm(createDeps(), events)
    const result = await client.complete(
      {
        taskId: 't-tool-markup',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'explain this' }],
        body: {
          tools: [
            {
              type: 'function',
              function: {
                name: 'get_related_segment_summaries',
                parameters: { type: 'object', properties: {} },
              },
            },
          ],
        },
      },
      {
        executeToolCall,
        onChunk: (event) => {
          if (event.content != null) {
            streamed.push(event.content)
          }
        },
      },
    )

    expect(result.content).toBe('plain answer')
    expect(executeToolCall).toHaveBeenCalledTimes(1)
    expect(createMock).toHaveBeenCalledTimes(3)
    expect(streamed.some((item) => item.includes('<tool_call'))).toBe(false)
  })

  it('keeps prose around tool-call markup without another request', async () => {
    const executeToolCall = vi.fn(async () => 'excerpt [1]')
    const streams = [
      createStream([
        {
          id: 'call_1',
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_1',
                    function: { name: 'get_related_segment_summaries', arguments: '{"question":"q"}' },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        },
        { id: 'call_1', usage },
      ]),
      createStream([
        {
          id: 'req-mixed',
          choices: [
            {
              delta: {
                content:
                  'Victor wonders. <tool_call><function=get_related_segment_summaries><parameter=query>jewel</parameter></function></tool_call>',
              },
              finish_reason: 'stop',
            },
          ],
        },
        { id: 'req-mixed', usage },
      ]),
    ]
    createMock.mockImplementation(async () => streams.shift())

    const { client } = await createLlm(createDeps(), events)
    const result = await client.complete(
      {
        taskId: 't-tool-mixed',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'explain this' }],
        body: {
          tools: [
            {
              type: 'function',
              function: {
                name: 'get_related_segment_summaries',
                parameters: { type: 'object', properties: {} },
              },
            },
          ],
        },
      },
      { executeToolCall },
    )

    expect(result.content).toBe('Victor wonders.')
    expect(createMock).toHaveBeenCalledTimes(2)
    expect(executeToolCall).toHaveBeenCalledTimes(1)
  })

  it('returns empty text when the answer round only emits tool-call markup', async () => {
    const executeToolCall = vi.fn(async () => 'excerpt [1]')
    const markup = '<tool_call><function=get_related_segment_summaries></function></tool_call>'
    const markupStream = (id: string) =>
      createStream([
        { id, choices: [{ delta: { content: markup }, finish_reason: 'stop' }] },
        { id, usage },
      ])
    const streams = [
      createStream([
        {
          id: 'call_1',
          choices: [
            {
              delta: {
                tool_calls: [
                  {
                    index: 0,
                    id: 'call_1',
                    function: { name: 'get_related_segment_summaries', arguments: '{"question":"q"}' },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
        },
        { id: 'call_1', usage },
      ]),
      markupStream('req-xml-1'),
      markupStream('req-xml-2'),
    ]
    createMock.mockImplementation(async () => streams.shift())

    const { client } = await createLlm(createDeps(), events)
    const result = await client.complete(
      {
        taskId: 't-tool-markup-empty',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'explain this' }],
        body: {
          tools: [
            {
              type: 'function',
              function: {
                name: 'get_related_segment_summaries',
                parameters: { type: 'object', properties: {} },
              },
            },
          ],
        },
      },
      { executeToolCall },
    )

    expect(result.content).toBe('')
    expect(createMock).toHaveBeenCalledTimes(3)
    expect(executeToolCall).toHaveBeenCalledTimes(1)
  })

  it('cancels an in-flight stream', async () => {
    createMock.mockImplementation(async () => {
      const controller = {
        signal: { aborted: false },
        abort: vi.fn(),
      }
      controller.abort.mockImplementation(() => {
        controller.signal.aborted = true
      })
      return {
        controller,
        async *[Symbol.asyncIterator]() {
          yield { id: 'req-1', choices: [{ delta: { content: 'Hi' } }] }
          await new Promise<void>((resolve) => {
            const timer = setInterval(() => {
              if (controller.signal.aborted) {
                clearInterval(timer)
                resolve()
              }
            }, 5)
          })
        },
      }
    })

    const { client } = await createLlm(createDeps(), events)
    const pending = client.complete({
      taskId: 't3',
      platformId: DefaultOfficialPlatformId,
      model: DefaultOfficialModelName,
      messages: [{ role: 'user', content: 'hi' }],
    })
    await vi.waitFor(() => expect(createMock).toHaveBeenCalled())
    await client.cancel('t3')
    await expect(pending).rejects.toThrow('You have cancelled the task.')
  })

  it('opens login when official AI is used without an access token', async () => {
    consumePendingLoginRequest()
    const deps = createDeps()
    deps.account.getUser = async () => ({ accessToken: '' }) as User
    const { client } = await createLlm(deps, events)
    await expect(
      client.complete({
        taskId: 't-login',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ).rejects.toBeInstanceOf(CustomError)
    expect(consumePendingLoginRequest()).toEqual({ reason: 'officialAi' })
    expect(createMock).not.toHaveBeenCalled()
  })

  it('opens login when official AI returns NotLogin', async () => {
    consumePendingLoginRequest()
    createMock.mockRejectedValue({
      message: JSON.stringify({ code: 34, data: 34, description: '请登录后再使用此功能' }),
    })
    const { client } = await createLlm(createDeps(), events)
    await expect(
      client.complete({
        taskId: 't-login-34',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ).rejects.toBeInstanceOf(CustomError)
    expect(consumePendingLoginRequest()).toEqual({ reason: 'officialAi' })
  })

  it('notifies quota when official AI returns 420', async () => {
    beginAiQuotaNoticeCycle()
    consumePendingAiQuotaNotice()
    setCurrentUser(signedInUser())
    const deps = createDeps()
    createMock.mockRejectedValue({
      message: JSON.stringify({ code: 420, data: 420, description: 'AI tokens have been used up' }),
    })
    const { client } = await createLlm(deps, events)
    await expect(
      client.complete({
        taskId: 't-quota-420',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ).rejects.toMatchObject({ code: 'no-ai-token' })
    expect(deps.aiQuota.markExhausted).toHaveBeenCalled()
    expect(consumePendingAiQuotaNotice()).toEqual({ intensity: 'dialog' })
  })

  it('notifies quota when SSE lhx_custom_error embeds code 420', async () => {
    beginAiQuotaNoticeCycle()
    consumePendingAiQuotaNotice()
    setCurrentUser(signedInUser())
    const payload = JSON.stringify({
      success: false,
      code: 420,
      description: 'The usage of AI has reached the quota.',
    })
    const deps = createDeps()
    createMock.mockResolvedValue(
      createStream([
        {
          id: 'req-1',
          choices: [
            {
              finish_reason: 'lhx_custom_error',
              delta: { content: payload },
              message: { content: payload },
            },
          ],
        },
      ]),
    )
    const { client } = await createLlm(deps, events)
    await expect(
      client.complete({
        taskId: 't-quota-sse',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ).rejects.toMatchObject({ code: 'no-ai-token' })
    expect(deps.aiQuota.markExhausted).toHaveBeenCalled()
    expect(consumePendingAiQuotaNotice()).toEqual({ intensity: 'dialog' })
  })

  it('notifies quota when a non-stream lhx_custom_error only has message.content', async () => {
    beginAiQuotaNoticeCycle()
    consumePendingAiQuotaNotice()
    setCurrentUser(signedInUser())
    const payload = JSON.stringify({
      success: false,
      code: 420,
      description: 'The usage of AI has reached the quota.',
    })
    const deps = createDeps()
    createMock.mockResolvedValue({
      choices: [
        {
          finish_reason: 'lhx_custom_error',
          message: { content: payload },
        },
      ],
    })
    const { client } = await createLlm(deps, events)
    await expect(
      client.complete({
        taskId: 't-quota-json',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'hi' }],
        body: { stream: false },
      }),
    ).rejects.toMatchObject({ code: 'no-ai-token' })
    expect(deps.aiQuota.markExhausted).toHaveBeenCalled()
    expect(consumePendingAiQuotaNotice()).toEqual({ intensity: 'dialog' })
  })

  it('does not notify quota when quotaNotice is none', async () => {
    beginAiQuotaNoticeCycle()
    consumePendingAiQuotaNotice()
    createMock.mockRejectedValue({
      message: JSON.stringify({ code: 420, description: 'AI tokens have been used up' }),
    })
    const { client } = await createLlm(createDeps(), events)
    await expect(
      client.complete({
        taskId: 't-quota-none',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'hi' }],
        quotaNotice: 'none',
      }),
    ).rejects.toMatchObject({ code: 'no-ai-token' })
    expect(consumePendingAiQuotaNotice()).toBeNull()
  })

  it('throws when the model asks for tools but no executor is provided', async () => {
    createMock.mockResolvedValue(
      createStream([
        {
          id: 'req-1',
          choices: [
            {
              delta: {
                tool_calls: [{ index: 0, id: 'call_1', function: { name: 'search', arguments: '{}' } }],
              },
              finish_reason: 'tool_calls',
            },
          ],
        },
        { id: 'req-1', usage },
      ]),
    )
    const { client } = await createLlm(createDeps(), events)
    await expect(
      client.complete({
        taskId: 't4',
        platformId: DefaultOfficialPlatformId,
        model: DefaultOfficialModelName,
        messages: [{ role: 'user', content: 'hi' }],
      }),
    ).rejects.toBeInstanceOf(CustomError)
  })
})

describe('LlmModelProvider', () => {
  it('notifies quota when official tokens are exhausted and no custom model exists', async () => {
    beginAiQuotaNoticeCycle()
    consumePendingAiQuotaNotice()
    setCurrentUser(signedInUser())
    const deps = createDeps()
    deps.account.getUser = async () => ({ availableAITokenCount: 0, accessToken: 'access-token' }) as User
    const { modelProvider } = await createLlm(deps, events)
    await expect(modelProvider.getModel('chat')).rejects.toMatchObject({ code: 'no-ai-token' })
    expect(consumePendingAiQuotaNotice()).toEqual({ intensity: 'dialog' })
  })

  it('setInUseModel persists the selected model', async () => {
    const { modelProvider } = await createLlm(createDeps(), events)
    await modelProvider.addSetting({
      id: 'p1',
      platform: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      models: [{ name: 'gpt-4o', title: 'GPT-4o' }],
    })
    await modelProvider.setInUseModel('p1', 'gpt-4o')
    const inUse = await modelProvider.getInuseModel()
    expect(inUse).toEqual({ platformId: 'p1', model: 'gpt-4o', modelLabel: 'GPT-4o' })
  })

  it('updateSetting accepts vue reactive provider objects', async () => {
    const { modelProvider } = await createLlm(createDeps(), events)
    await modelProvider.addSetting({
      id: 'p1',
      platform: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      models: [{ name: 'gpt-4o', title: 'GPT-4o' }],
    })
    const [setting] = await modelProvider.getSettings(true)
    const reactiveSetting = reactive(setting)
    await expect(
      modelProvider.updateSetting({
        ...reactiveSetting,
        platform: 'OpenAI',
        apiKey: 'sk-test',
      }),
    ).resolves.toBeUndefined()
    const [updated] = await modelProvider.getSettings(true)
    expect(updated.platform).toBe('OpenAI')
    expect(updated.apiKey).toBe('sk-test')
  })
})
