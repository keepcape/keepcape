import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  buildBookContextFromSegmentSummaries,
  createGuideQuestionGenerator,
  parseQuestionsJsonResponse,
  resetGuideQuestionRuntime,
  RESOURCE_QUESTIONS_TABLE,
} from '@/ai/guide'
import type { ISegmentSummaryGenerator, Segment } from '@/ai/summary'
import type { ILlmClient, ILlmModelProvider, LlmCompleteCallbacks, LlmCompleteRequest, LlmCompleteResult } from '@/ai/llm'
import type { IKVStorage } from '@/storage/IKVStorage'

class MemoryStorage implements IKVStorage {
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
    return (this.table(tableName).get(key) ?? null) as T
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

const createLlm = (
  complete: (request: LlmCompleteRequest, callbacks?: LlmCompleteCallbacks) => Promise<LlmCompleteResult>,
) => {
  const completeMock = vi.fn(complete)
  return {
    completeMock,
    client: {
      complete: completeMock,
      cancel: vi.fn(),
      cancelAll: vi.fn(),
      resolveModel: vi.fn(),
    } as unknown as ILlmClient,
    modelProvider: {
      getInuseModel: vi.fn(async () => ({ platformId: 'p1', model: 'm1' })),
    } as unknown as ILlmModelProvider,
  }
}

describe('guide question helpers', () => {
  it('parses questions JSON and fenced payloads', () => {
    expect(parseQuestionsJsonResponse('{"questions":["A","B","", 1]}')).toEqual(['A', 'B'])
    expect(parseQuestionsJsonResponse('```json\n{"questions":["C"]}\n```')).toEqual(['C'])
    expect(parseQuestionsJsonResponse('nope')).toEqual([])
  })

  it('builds ordered section context and truncates', () => {
    const segments: Segment[] = [
      { id: '1', title: 'One', summary: 'aaa' },
      { id: '2', title: 'Two', summary: 'bbb' },
    ]
    expect(buildBookContextFromSegmentSummaries(segments, 100_000)).toContain('## One')
    expect(buildBookContextFromSegmentSummaries(segments, 20)).toContain('omitted')
  })
})

describe('createGuideQuestionGenerator', () => {
  beforeEach(() => {
    resetGuideQuestionRuntime()
  })

  it('does not call the LLM when there are no usable summaries', async () => {
    const { client, modelProvider, completeMock } = createLlm(async () => ({ success: true, content: '' }))
    const summaries: ISegmentSummaryGenerator = {
      getSegments: async () => [],
      listStoredSegments: async () => [],
      generateSummaries: async () => [],
    }
    const generator = createGuideQuestionGenerator({
      client,
      modelProvider,
      kv: new MemoryStorage(),
      summaryGenerator: summaries,
      getResponseLanguage: async () => ({ code: 'en', title: 'English' }),
      getUser: async () => ({ availableAITokenCount: 10 }),
    })
    await expect(generator.generateQuestions('book-1')).resolves.toEqual([])
    expect(completeMock).not.toHaveBeenCalled()
  })

  it('stores generated questions and reuses getQuestions cache', async () => {
    const kv = new MemoryStorage()
    const { client, modelProvider, completeMock } = createLlm(async (_request, callbacks) => {
      const content = '{"questions":["Q1","Q2"]}'
      await callbacks?.onChunk?.({ chunk: content, content, done: true })
      return { success: true, content }
    })
    const generator = createGuideQuestionGenerator({
      client,
      modelProvider,
      kv,
      summaryGenerator: {
        getSegments: async () => [{ id: '1', title: 'Ch1', summary: 'Hello', isFinished: true }],
        listStoredSegments: async () => [],
        generateSummaries: async () => [],
      },
      getResponseLanguage: async () => ({ code: 'zh-Hans', title: 'Chinese' }),
      getBookTitle: async () => 'Demo Book',
      getUser: async () => ({ availableAITokenCount: 10 }),
    })
    const questions = await generator.generateQuestions('book-1')
    expect(questions).toEqual(['Q1', 'Q2'])
    expect(completeMock).toHaveBeenCalledTimes(1)
    const system = completeMock.mock.calls[0][0].messages[0].content as string
    expect(system).toContain('who is doing what')
    expect(system).not.toContain('plan a trip')
    const stored = await kv.get<{ questions: string[] }>(RESOURCE_QUESTIONS_TABLE, 'book-1')
    expect(stored?.questions).toEqual(['Q1', 'Q2'])
    await expect(generator.getQuestions('book-1')).resolves.toEqual(['Q1', 'Q2'])
  })

  it('shares one inflight generateQuestions per resource', async () => {
    let resolveComplete: ((value: LlmCompleteResult) => void) | undefined
    const { client, modelProvider, completeMock } = createLlm(
      () =>
        new Promise<LlmCompleteResult>((resolve) => {
          resolveComplete = resolve
        }),
    )
    const generator = createGuideQuestionGenerator({
      client,
      modelProvider,
      kv: new MemoryStorage(),
      summaryGenerator: {
        getSegments: async () => [{ id: '1', summary: 'x', isFinished: true }],
        listStoredSegments: async () => [],
        generateSummaries: async () => [],
      },
      getResponseLanguage: async () => ({ code: 'en', title: 'English' }),
      getUser: async () => ({ availableAITokenCount: 10 }),
    })
    const first = generator.generateQuestions('book-1')
    const second = generator.generateQuestions('book-1')
    await vi.waitFor(() => expect(completeMock).toHaveBeenCalledTimes(1))
    resolveComplete?.({ success: true, content: '{"questions":["Only once"]}' })
    const [a, b] = await Promise.all([first, second])
    expect(a).toEqual(['Only once'])
    expect(b).toEqual(['Only once'])
    expect(completeMock).toHaveBeenCalledTimes(1)
  })
})
