import { describe, expect, it, vi } from 'vitest'
import type { ISegmentSummaryGenerator } from '@/ai/summary/ISegmentSummaryGenerator'
import type { Segment } from '@/ai/summary/types'
import { attachBookTools } from '@/ai/tools/attachBookTools'
import {
  RELATED_SEGMENT_SUMMARIES_TOOL_NAME,
  relatedSegmentSummariesTool,
} from '@/ai/tools/relatedSegmentSummariesTool'
import { FULL_BOOK_SEGMENT_SUMMARIES_TOOL_NAME } from '@/ai/tools/fullBookSegmentSummariesTool'

const segment = (id: string, extra: Partial<Segment> = {}): Segment => ({
  id,
  startFileIndex: 0,
  startOffset: 0,
  endFileIndex: 0,
  endOffset: 5,
  ...extra,
})

const createGenerator = (overrides: Partial<ISegmentSummaryGenerator> = {}): ISegmentSummaryGenerator => ({
  generateSummaries: vi.fn(async () => []),
  getSegments: vi.fn(async () => []),
  listStoredSegments: vi.fn(async () => []),
  getRelatedSegments: vi.fn(async () => []),
  getPartialSpineText: vi.fn(async () => ''),
  getSpineFulltext: vi.fn(async () => ''),
  ...overrides,
})

describe('attachBookTools', () => {
  it('selects related segments then returns remapped excerpts, not [f…] markers', async () => {
    const generator = createGenerator({
      getRelatedSegments: vi.fn(async (simpleId) =>
        simpleId === 'book-a' ? [segment('s1')] : [segment('s2', { startOffset: 10, endOffset: 15 })],
      ),
      getPartialSpineText: vi.fn(async (simpleId) =>
        simpleId === 'book-a' ? 'Hello[f0-0-5]' : 'World[f0-10-15]',
      ),
    })
    const attached = attachBookTools({
      resources: [
        { simpleId: 'book-a', title: 'Book A' },
        { simpleId: 'book-b', title: 'Book B' },
      ],
      generator,
    })
    expect(attached.tools.map((tool) => tool.function.name)).toEqual([
      RELATED_SEGMENT_SUMMARIES_TOOL_NAME,
      FULL_BOOK_SEGMENT_SUMMARIES_TOOL_NAME,
    ])
    const text = await attached.executeToolCall({
      id: 'call-1',
      type: 'function',
      function: { name: RELATED_SEGMENT_SUMMARIES_TOOL_NAME, arguments: '{"question":"money"}' },
    })
    expect(text).toContain('Hello[1]')
    expect(text).toContain('World[2]')
    expect(text).toContain('Source: Book A')
    expect(text).toContain('Source: Book B')
    expect(text).not.toMatch(/\[f\d/)
    expect(generator.getRelatedSegments).toHaveBeenCalledTimes(2)
    expect(generator.getPartialSpineText).toHaveBeenCalledWith(
      'book-a',
      0,
      0,
      0,
      5,
      expect.objectContaining({ appendTextLocation: true }),
    )
    const citations = attached.getCitations()
    expect(citations).toHaveLength(2)
    expect(citations[0]).toMatchObject({
      id: '1',
      simpleId: 'book-a',
      fileIndex: 0,
      startTextOffset: 0,
      endTextOffset: 5,
    })
    expect(citations[1]).toMatchObject({ id: '2', simpleId: 'book-b' })
  })

  it('loads full-book summaries per book without mixing them into one prompt', async () => {
    const generator = createGenerator({
      getSegments: vi.fn(async (simpleId) => [
        { id: `${simpleId}-1`, summary: `${simpleId} summary` },
      ]),
    })
    const attached = attachBookTools({
      resources: [
        { simpleId: 'book-a', title: 'Book A' },
        { simpleId: 'book-b', title: 'Book B' },
      ],
      generator,
    })
    const text = await attached.executeToolCall({
      id: 'call-2',
      type: 'function',
      function: { name: FULL_BOOK_SEGMENT_SUMMARIES_TOOL_NAME, arguments: '{}' },
    })
    expect(text).toContain('Source: Book A')
    expect(text).toContain('book-a summary')
    expect(text).toContain('Source: Book B')
    expect(text).toContain('book-b summary')
    expect(generator.getSegments).toHaveBeenCalledTimes(2)
    expect(attached.getCitations()).toEqual([])
  })

  it('accepts query as an alias and prefers question', async () => {
    const questionParameter = relatedSegmentSummariesTool.function.parameters as {
      properties?: { question?: { description?: string } }
    }
    expect(questionParameter.properties?.question?.description).toContain('JSON field name must be `question`')
    const generator = createGenerator({
      getRelatedSegments: vi.fn(async () => [segment('s1')]),
      getPartialSpineText: vi.fn(async () => 'Hello[f0-0-5]'),
    })
    const attached = attachBookTools({
      resources: [{ simpleId: 'book-a', title: 'Book A' }],
      generator,
    })
    const fromQuery = await attached.executeToolCall({
      id: 'call-query',
      type: 'function',
      function: { name: RELATED_SEGMENT_SUMMARIES_TOOL_NAME, arguments: '{"query":"jewel pocket"}' },
    })
    expect(fromQuery).toContain('Hello[1]')
    expect(generator.getRelatedSegments).toHaveBeenCalledWith('book-a', 'jewel pocket', undefined)
    await attached.executeToolCall({
      id: 'call-both',
      type: 'function',
      function: {
        name: RELATED_SEGMENT_SUMMARIES_TOOL_NAME,
        arguments: '{"question":"from-question","query":"from-query"}',
      },
    })
    expect(generator.getRelatedSegments).toHaveBeenLastCalledWith('book-a', 'from-question', undefined)
    const missing = await attached.executeToolCall({
      id: 'call-empty',
      type: 'function',
      function: { name: RELATED_SEGMENT_SUMMARIES_TOOL_NAME, arguments: '{}' },
    })
    expect(missing).toBe('(No question provided for segment lookup.)')
  })
})
