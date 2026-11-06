import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ISegmentSummaryGenerator } from '@/ai/summary/ISegmentSummaryGenerator'
import {
  AUTO_SEGMENT_SUMMARY_MAX_BYTES,
  ensureBookSegmentSummaries,
  ensureBooksSegmentSummaries,
  resetNoAskLongTextSimpleIds,
} from '@/ai/summary/ensureBookSegmentSummaries'
import type { Segment } from '@/ai/summary/types'

const existing: Segment[] = [{ id: 's1', summary: 'cached', isFinished: true }]
const unfinished: Segment[] = [{ id: 'u1', summary: '', isFinished: false, isError: true }]

const createGenerator = (overrides: Partial<ISegmentSummaryGenerator> = {}): ISegmentSummaryGenerator => ({
  generateSummaries: vi.fn(async () => existing),
  getSegments: vi.fn(async () => []),
  listStoredSegments: vi.fn(async () => []),
  getRelatedSegments: vi.fn(async () => []),
  getPartialSpineText: vi.fn(async () => ''),
  getSpineFulltext: vi.fn(async () => 'short text'),
  ...overrides,
})

describe('ensureBookSegmentSummaries', () => {
  beforeEach(() => {
    resetNoAskLongTextSimpleIds()
  })

  it('skips generation when usable summaries already exist', async () => {
    const generator = createGenerator({
      getSegments: vi.fn(async () => existing),
    })
    const result = await ensureBookSegmentSummaries({ simpleId: 'book-a', generator })
    expect(result).toEqual({ segments: existing, didGenerate: false })
    expect(generator.getSpineFulltext).not.toHaveBeenCalled()
    expect(generator.generateSummaries).not.toHaveBeenCalled()
  })

  it('asks for consent when the extracted text is over the auto byte limit', async () => {
    const longText = 'a'.repeat(AUTO_SEGMENT_SUMMARY_MAX_BYTES + 1)
    const askLongTextConsent = vi.fn(async () => true)
    const onAwaitingLongTextConsent = vi.fn()
    const generator = createGenerator({
      getSegments: vi
        .fn()
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce(existing),
      getSpineFulltext: vi.fn(async () => longText),
      generateSummaries: vi.fn(async () => existing),
    })
    const result = await ensureBookSegmentSummaries({
      simpleId: 'book-long',
      generator,
      askLongTextConsent,
      onAwaitingLongTextConsent,
    })
    expect(onAwaitingLongTextConsent).toHaveBeenCalled()
    expect(askLongTextConsent).toHaveBeenCalledWith(longText.length)
    expect(generator.generateSummaries).toHaveBeenCalled()
    expect(result.didGenerate).toBe(true)
  })

  it('keeps declined books out of the usable set', async () => {
    const longText = 'a'.repeat(AUTO_SEGMENT_SUMMARY_MAX_BYTES + 1)
    const generator = createGenerator({
      getSegments: vi.fn(async (simpleId) => (simpleId === 'ready' ? existing : [])),
      getSpineFulltext: vi.fn(async () => longText),
    })
    const result = await ensureBooksSegmentSummaries(['ready', 'long'], {
      generator,
      askLongTextConsent: async () => false,
    })
    expect(result.usableSimpleIds).toEqual(['ready'])
    expect(result.declinedIds).toEqual(['long'])
    expect(generator.generateSummaries).not.toHaveBeenCalled()
  })

  it('asks again before resuming stored segments of an over-limit book', async () => {
    const longText = 'a'.repeat(AUTO_SEGMENT_SUMMARY_MAX_BYTES + 1)
    const askLongTextConsent = vi.fn(async () => false)
    const generator = createGenerator({
      listStoredSegments: vi.fn(async () => unfinished),
      getSpineFulltext: vi.fn(async () => longText),
    })
    const result = await ensureBookSegmentSummaries({
      simpleId: 'book-stored-long',
      generator,
      askLongTextConsent,
    })
    expect(askLongTextConsent).toHaveBeenCalledWith(longText.length)
    expect(generator.generateSummaries).not.toHaveBeenCalled()
    expect(result).toEqual({ segments: [], didGenerate: false, declined: true })
  })

  it('resumes stored segments without asking when the book stays within the byte limit', async () => {
    const askLongTextConsent = vi.fn(async () => false)
    const generator = createGenerator({
      getSegments: vi.fn().mockResolvedValueOnce([]).mockResolvedValueOnce(existing),
      listStoredSegments: vi.fn(async () => unfinished),
      getSpineFulltext: vi.fn(async () => 'short text'),
    })
    const result = await ensureBookSegmentSummaries({
      simpleId: 'book-stored-short',
      generator,
      askLongTextConsent,
    })
    expect(askLongTextConsent).not.toHaveBeenCalled()
    expect(generator.generateSummaries).toHaveBeenCalled()
    expect(result).toEqual({ segments: existing, didGenerate: true })
  })

  it('does not resume stored segments after long-text analysis was declined', async () => {
    const longText = 'a'.repeat(AUTO_SEGMENT_SUMMARY_MAX_BYTES + 1)
    const generator = createGenerator({
      listStoredSegments: vi.fn(async () => unfinished),
      getSpineFulltext: vi.fn(async () => longText),
    })
    await ensureBookSegmentSummaries({
      simpleId: 'book-stored-declined',
      generator,
      askLongTextConsent: async () => false,
    })
    const again = await ensureBookSegmentSummaries({
      simpleId: 'book-stored-declined',
      generator,
      askLongTextConsent: async () => true,
    })
    expect(generator.generateSummaries).not.toHaveBeenCalled()
    expect(generator.getSpineFulltext).toHaveBeenCalledTimes(1)
    expect(again.declined).toBe(true)
  })
})
