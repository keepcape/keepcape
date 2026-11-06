import { describe, expect, it } from 'vitest'
import { parseCitedIds } from '@/ai/chat/citations'
import { createCitationCollector, remapLocatedCitations } from '@/ai/chat/remapLocatedCitations'
import { parseTextLocations } from '@/services/texts/textLocation'

describe('remapLocatedCitations', () => {
  it('rewrites [f…] markers into sequential [n] citations with positions', () => {
    const remapped = remapLocatedCitations('Hello[f0-0-5]', {
      simpleId: 'book-a',
      title: 'Book A',
    })
    expect(remapped.text).toBe('Hello[1]')
    expect(remapped.text).not.toContain('[f')
    expect(remapped.citations).toEqual([
      {
        id: '1',
        simpleId: 'book-a',
        resourceTitle: 'Book A',
        fileIndex: 0,
        startTextOffset: 0,
        endTextOffset: 5,
        snippet: 'Hello',
      },
    ])
    expect(parseCitedIds(remapped.text)).toEqual(['1'])
  })

  it('continues numbering across books in the collector', () => {
    const collector = createCitationCollector()
    const first = collector.append('Alpha[f0-0-5]', { simpleId: 'a', title: 'A' }, 'Source: A')
    const second = collector.append('Beta[f1-10-14]\nGamma[f1-20-25]', { simpleId: 'b', title: 'B' }, 'Source: B')
    expect(first).toContain('Alpha[1]')
    expect(first).not.toMatch(/\[f\d/)
    expect(second).toContain('Beta[2]')
    expect(second).toContain('Gamma[3]')
    expect(second).not.toMatch(/\[f\d/)
    const citations = collector.getCitations()
    expect(citations.map((item) => item.id)).toEqual(['1', '2', '3'])
    expect(citations[1]).toMatchObject({
      simpleId: 'b',
      fileIndex: 1,
      startTextOffset: 10,
      endTextOffset: 14,
    })
  })

  it('parses location markers including fullwidth hyphens', () => {
    expect(parseTextLocations('x[f2-8-12]')).toEqual([
      expect.objectContaining({ fileIndex: 2, startOffset: 8, endOffset: 12, index: 1 }),
    ])
  })
})
