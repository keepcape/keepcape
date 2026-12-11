import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  hashSegmentId,
  isSegmentSummaryFinished,
  resetSegmentSummaryRuntime,
  SEGMENT_ID_HASH,
  SegmentSummaryGenerator,
  selectRelatedSegments,
  sortSegmentsByLinearOrder,
  type Segment,
} from '@/ai/summary'
import { parseRelatedSegmentIdsFromModelText } from '@/ai/summary/relatedSegments'
import { DefaultOfficialPlatformId, type ILlmClient, type ILlmModelProvider, type LlmCompleteCallbacks, type LlmCompleteRequest, type LlmCompleteResult } from '@/ai/llm'
import type {
  ISegmentSummaryStorage,
  SegmentSummaryStatusFilter,
  StoredSegmentSummary,
} from '@/storage/ISegmentSummaryStorage'
import type { IFileParser } from '@foxycape/core/kernal'
import type { ICrypto } from '@foxycape/core/kernal/crypto/ICrypto'
import type { IAccount } from '@/account'
import type { User } from '@/user/types'
import type { ITextBuilder, SpineTextResult } from '@/services/texts/ITextBuilder'

const OWNER = 'owner-1'
const BOOK = 'book-1'

const mockSegmentDigest: ICrypto['digest'] = async (data, algorithm = 'SHA-256') =>
  `${algorithm}:${String(data).slice(0, 24)}`

class MemorySegmentSummaryStorage implements ISegmentSummaryStorage {
  private readonly rows = new Map<string, StoredSegmentSummary>()

  private rowKey = (ownerId: string, simpleId: string, segmentId: string) =>
    `${ownerId}\0${simpleId}\0${segmentId}`

  get = async (ownerId: string, simpleId: string, segmentId: string) =>
    this.rows.get(this.rowKey(ownerId, simpleId, segmentId))

  put = async (ownerId: string, segment: Segment) => {
    if (!segment.simpleId || !segment.id) {
      return
    }
    this.rows.set(this.rowKey(ownerId, segment.simpleId, segment.id), {
      ...segment,
      ownerId,
      simpleId: segment.simpleId,
      segmentId: segment.id,
      isFinished: segment.isFinished === true,
      isError: segment.isError === true,
    })
  }

  listByOwner = async (ownerId: string) =>
    [...this.rows.values()].filter((item) => item.ownerId === ownerId)

  listByResource = async (ownerId: string, simpleId: string) =>
    [...this.rows.values()]
      .filter((item) => item.ownerId === ownerId && item.simpleId === simpleId)
      .sort((left, right) => (left.sequence ?? 0) - (right.sequence ?? 0))

  listByStatus = async (
    ownerId: string,
    simpleId: string,
    status: SegmentSummaryStatusFilter,
  ) => {
    let rows = await this.listByResource(ownerId, simpleId)
    if (status.isFinished != null) {
      rows = rows.filter((item) => item.isFinished === status.isFinished)
    }
    if (status.isError != null) {
      rows = rows.filter((item) => item.isError === status.isError)
    }
    return rows
  }

  delete = async (ownerId: string, simpleId: string, segmentId: string) => {
    this.rows.delete(this.rowKey(ownerId, simpleId, segmentId))
  }

  deleteByResource = async (ownerId: string, simpleId: string) => {
    for (const [key, item] of [...this.rows]) {
      if (item.ownerId === ownerId && item.simpleId === simpleId) {
        this.rows.delete(key)
      }
    }
  }
}

const finished = (partial: Partial<Segment> & { id: string }): Segment => ({
  summary: 'ok',
  isFinished: true,
  isError: false,
  errorCount: 0,
  sequence: 0,
  simpleId: BOOK,
  ...partial,
})

const unfinished = (partial: Partial<Segment> & { id: string }): Segment => ({
  summary: '',
  isFinished: false,
  isError: true,
  errorCount: 1,
  sequence: 0,
  simpleId: BOOK,
  ...partial,
})

const seed = async (storage: ISegmentSummaryStorage, segments: Segment[]) => {
  for (const segment of segments) {
    await storage.put(OWNER, { ...segment, simpleId: segment.simpleId ?? BOOK })
  }
}

const createLlm = (
  complete: (request: LlmCompleteRequest, callbacks?: LlmCompleteCallbacks) => Promise<LlmCompleteResult>,
  platformId = 'p1',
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
      getInuseModel: vi.fn(async () => ({ platformId, model: 'm1' })),
    } as unknown as ILlmModelProvider,
  }
}

const createTextBuilder = (spineText: string): ITextBuilder => ({
  getNavPointText: async () => ({ text: '' }),
  getNavPointTexts: async () => [],
  getSpineTexts: async () =>
    [
      { url: 'ch1', text: spineText, length: spineText.length, fileIndex: 0 },
    ] satisfies SpineTextResult[],
  getSpineText: async () => ({ url: 'ch1', text: spineText, length: spineText.length, fileIndex: 0 }),
  getSingleNavPointText: async () => ({}),
  getPartialSpineText: async () => spineText,
})

const createGenerator = (options?: {
  segmentSummary?: MemorySegmentSummaryStorage
  complete?: (request: LlmCompleteRequest, callbacks?: LlmCompleteCallbacks) => Promise<LlmCompleteResult>
  spineText?: string
  release?: () => Promise<void>
  platformId?: string
  availableAITokenCount?: number
}) => {
  const segmentSummary = options?.segmentSummary ?? new MemorySegmentSummaryStorage()
  const { client, modelProvider, completeMock } = createLlm(
    options?.complete ??
      (async () => ({
        success: true,
        content: 'A short summary.',
        usage: { completion_tokens: 4, prompt_tokens: 10 },
      })),
    options?.platformId,
  )
  const release = options?.release ?? vi.fn(async () => undefined)
  const generator = new SegmentSummaryGenerator({
    client,
    modelProvider,
    storage: segmentSummary,
    account: {
      getOwnerId: async () => OWNER,
      getUser: async () =>
        ({ availableAITokenCount: options?.availableAITokenCount ?? 100 }) as User,
    } as IAccount,
    crypto: {
      digest: mockSegmentDigest,
    } as ICrypto,
    getTextBuilder: async () => createTextBuilder(options?.spineText ?? 'Hello world.'),
    resolveFileParser: async () => ({
      fileParser: {
        extension: 'epub',
        getNav: async () => ({ navPoints: [] }),
      } as unknown as IFileParser,
      release,
    }),
  })
  return { generator, client, modelProvider, segmentSummary, completeMock, release }
}

describe('hashSegmentId', () => {
  it('uses SHA-1(simpleId + SHA-1(text)) so the same text differs across books', async () => {
    const digest = vi.fn<ICrypto['digest']>(async (data, algorithm = 'SHA-256') => {
      expect(algorithm).toBe(SEGMENT_ID_HASH)
      return `sha1:${String(data)}`
    })
    const left = await hashSegmentId({ digest }, 'book-a', 'same chapter')
    const right = await hashSegmentId({ digest }, 'book-b', 'same chapter')
    const again = await hashSegmentId({ digest }, 'book-a', 'same chapter')
    expect(left).toBe('sha1:book-a:sha1:same chapter')
    expect(right).toBe('sha1:book-b:sha1:same chapter')
    expect(again).toBe(left)
    expect(left).not.toBe(right)
    expect(digest).toHaveBeenCalledWith('same chapter', 'SHA-1')
    expect(digest).toHaveBeenCalledWith('book-a:sha1:same chapter', 'SHA-1')
  })
})

describe('segment summary helpers', () => {
  it('treats finished and legacy summary rows as complete', () => {
    expect(isSegmentSummaryFinished({ id: '1', isFinished: true })).toBe(true)
    expect(isSegmentSummaryFinished({ id: '2', summary: 'x', isError: false })).toBe(true)
    expect(isSegmentSummaryFinished({ id: '3', isFinished: false, summary: 'x' })).toBe(false)
  })

  it('sorts by sequence then spine position', () => {
    const sorted = sortSegmentsByLinearOrder([
      { id: 'b', sequence: 2, startFileIndex: 0, startOffset: 0 },
      { id: 'a', sequence: 0, startFileIndex: 1, startOffset: 9 },
      { id: 'c', sequence: 0, startFileIndex: 0, startOffset: 3 },
    ])
    expect(sorted.map((item) => item.id)).toEqual(['c', 'a', 'b'])
  })

  it('parses related-segment ids from JSON', () => {
    expect(parseRelatedSegmentIdsFromModelText('{"Thinking":"x","answer":["1","2","3","4","5","6"]}')).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ])
    expect(parseRelatedSegmentIdsFromModelText('```json\n{"answer":["a"]}\n```')).toEqual(['a'])
    expect(parseRelatedSegmentIdsFromModelText('not-json')).toBeNull()
  })
})

describe('SegmentSummaryGenerator', () => {
  beforeEach(() => {
    resetSegmentSummaryRuntime()
  })

  it('returns cached segments when the bad ratio is within the tolerance', async () => {
    const segmentSummary = new MemorySegmentSummaryStorage()
    await seed(segmentSummary, [
      finished({ id: '1', sequence: 0 }),
      unfinished({ id: '2', sequence: 1 }),
    ])
    const { generator } = createGenerator({ segmentSummary })
    const ok = await generator.getSegments(BOOK, 0.5)
    expect(ok.map((item) => item.id)).toEqual(['1', '2'])
    const rejected = await generator.getSegments(BOOK, 0.2)
    expect(rejected).toEqual([])
  })

  it('reuses finished cache and skips LLM', async () => {
    const segmentSummary = new MemorySegmentSummaryStorage()
    await seed(segmentSummary, [finished({ id: '1', sequence: 0, summary: 'cached' })])
    const { generator, completeMock } = createGenerator({ segmentSummary })
    const segments = await generator.generateSummaries(BOOK)
    expect(segments[0].summary).toBe('cached')
    expect(completeMock).not.toHaveBeenCalled()
  })

  it('does not auto-retry when errorCount is above 3', async () => {
    const segmentSummary = new MemorySegmentSummaryStorage()
    await seed(segmentSummary, [unfinished({ id: '1', sequence: 0, errorCount: 4 })])
    const { generator, completeMock } = createGenerator({ segmentSummary })
    const segments = await generator.generateSummaries(BOOK)
    expect(segments[0].errorCount).toBe(4)
    expect(completeMock).not.toHaveBeenCalled()
  })

  it('reports resumed progress from already finished segments', async () => {
    const segmentSummary = new MemorySegmentSummaryStorage()
    await seed(segmentSummary, [
      finished({ id: 'done', sequence: 0 }),
      unfinished({
        id: 'todo',
        sequence: 1,
        errorCount: 0,
        startFileIndex: 0,
        startOffset: 0,
        endFileIndex: 0,
        endOffset: 12,
      }),
    ])
    const progress: number[] = []
    const { generator } = createGenerator({ segmentSummary })
    await generator.generateSummaries(BOOK, {
      progressCallback: (value) => {
        progress.push(value)
      },
    })
    expect(progress[0]).toBe(0.5)
  })

  it('retries unfinished rows when forceRetryUnfinished is set', async () => {
    const segmentSummary = new MemorySegmentSummaryStorage()
    const spineText = 'Hello world.'
    await seed(segmentSummary, [
      unfinished({
        id: await hashSegmentId({ digest: mockSegmentDigest }, BOOK, spineText),
        sequence: 0,
        errorCount: 4,
        startFileIndex: 0,
        startOffset: 0,
        endFileIndex: 0,
        endOffset: spineText.length,
      }),
    ])
    const { generator, completeMock } = createGenerator({ segmentSummary, spineText })
    const segments = await generator.generateSummaries(BOOK, { forceRetryUnfinished: true })
    expect(completeMock).toHaveBeenCalled()
    expect(segments[0].isFinished).toBe(true)
    expect(segments[0].summary).toBe('A short summary.')
  })

  it('shares one inflight generateSummaries per resource', async () => {
    let resolveComplete: ((value: LlmCompleteResult) => void) | undefined
    const { generator, completeMock } = createGenerator({
      complete: () =>
        new Promise<LlmCompleteResult>((resolve) => {
          resolveComplete = resolve
        }),
    })
    const first = generator.generateSummaries(BOOK)
    const second = generator.generateSummaries(BOOK)
    await vi.waitFor(() => expect(completeMock).toHaveBeenCalledTimes(1))
    resolveComplete?.({
      success: true,
      content: 'shared',
      usage: { completion_tokens: 1, prompt_tokens: 2 },
    })
    const [a, b] = await Promise.all([first, second])
    expect(a[0].summary).toBe('shared')
    expect(b[0].summary).toBe('shared')
    expect(completeMock).toHaveBeenCalledTimes(1)
  })

  it('selects at most five related segments from model JSON', async () => {
    const segmentSummary = new MemorySegmentSummaryStorage()
    await seed(
      segmentSummary,
      [1, 2, 3, 4, 5, 6].map((n) =>
        finished({
          id: `seg-${n}`,
          sequence: n - 1,
          title: `T${n}`,
          summary: `summary ${n}`,
        }),
      ),
    )
    const { generator, client, modelProvider, completeMock } = createGenerator({
      segmentSummary,
      complete: async () => ({
        success: true,
        content: '{"Thinking":"match","answer":["1","3","6","2","4","5"]}',
      }),
    })
    const segments = await generator.getSegments(BOOK, 0.2)
    const related = await selectRelatedSegments(
      {
        client,
        modelProvider,
        getResponseLanguage: async () => ({ code: 'zh-Hans', title: 'Chinese' }),
        getUser: async () => ({ availableAITokenCount: 100 }),
      },
      segments,
      'what is this about',
    )
    expect(completeMock).toHaveBeenCalledTimes(1)
    expect(related.map((item) => item.id)).toEqual(['seg-1', 'seg-2', 'seg-3', 'seg-4', 'seg-6'])
  })

  it('does not persist empty segments when official AI quota is empty', async () => {
    const segmentSummary = new MemorySegmentSummaryStorage()
    const { generator, completeMock } = createGenerator({
      segmentSummary,
      platformId: DefaultOfficialPlatformId,
      availableAITokenCount: 0,
    })
    await expect(generator.generateSummaries(BOOK)).rejects.toMatchObject({ code: 'no-ai-token' })
    expect(completeMock).not.toHaveBeenCalled()
    expect(await segmentSummary.listByResource(OWNER, BOOK)).toEqual([])
  })

  it('generates without an open reader and releases the headless parser', async () => {
    const { generator, completeMock, release } = createGenerator()
    const segments = await generator.generateSummaries(BOOK)
    expect(segments[0].isFinished).toBe(true)
    expect(segments[0].summary).toBe('A short summary.')
    expect(completeMock).toHaveBeenCalled()
    expect(completeMock.mock.calls[0][0].body?.stream).toBe(false)
    expect(release).toHaveBeenCalledTimes(1)
  })

  it('does not release a parser when cached summaries are reused', async () => {
    const segmentSummary = new MemorySegmentSummaryStorage()
    await seed(segmentSummary, [finished({ id: '1', sequence: 0, summary: 'cached' })])
    const { generator, release } = createGenerator({ segmentSummary })
    await generator.generateSummaries(BOOK)
    expect(release).not.toHaveBeenCalled()
  })
})
