import { describe, expect, it } from 'vitest'
import {
  collectChatSimpleIds,
  createSelectionCitation,
  formatCitationContext,
  linkifyCitationRefs,
  parseCiteHref,
  parseCitedIds,
  resolveMessageCitations,
  splitCitationText,
  stripUnmatchedCitationRefs,
} from '@/ai/chat/citations'
import type { DocumentCitation, LlmChat } from '@/ai/chat/types'

const citation = (id: string, simpleId = 'doc-1'): DocumentCitation => ({
  id,
  simpleId,
  resourceTitle: `Doc ${simpleId}`,
  snippet: `excerpt ${id}`,
})

describe('ai citations', () => {
  it('collects unique resource ids from scope', () => {
    const chat: Pick<LlmChat, 'scope'> = {
      scope: { simpleIds: ['doc-1', 'doc-2', 'doc-2'] },
    }
    expect(collectChatSimpleIds(chat).sort()).toEqual(['doc-1', 'doc-2'])
  })

  it('creates a selection citation and formats short refs', () => {
    const created = createSelectionCitation({
      simpleId: 'doc-1',
      resourceTitle: 'Guide',
      selectedText: 'hello world',
      navPointTitle: 'Ch 1',
      navUrl: ' ch.xhtml#s1 ',
      fileIndex: 2,
      startTextOffset: 10,
      endTextOffset: 21,
    })
    expect(created?.id).toBe('1')
    expect(created?.fileIndex).toBe(2)
    expect(created?.startTextOffset).toBe(10)
    expect(created?.endTextOffset).toBe(21)
    expect(created?.navUrl).toBe('ch.xhtml#s1')
    expect(formatCitationContext([created!])).toContain('[1] Guide / Ch 1')
  })

  it('resolves only refs that the model actually copied', () => {
    const available = [citation('1'), citation('2', 'doc-2')]
    expect(parseCitedIds('See [1] and [2].')).toEqual(['1', '2'])
    expect(resolveMessageCitations('Only [2] applies.', available).map((item) => item.id)).toEqual([
      '2',
    ])
    expect(resolveMessageCitations('No refs here', available)).toEqual([])
  })

  it('splits inline citation markers for rendering', () => {
    expect(splitCitationText('A [1] B')).toEqual([
      { type: 'text', text: 'A ' },
      { type: 'cite', id: '1' },
      { type: 'text', text: ' B' },
    ])
    expect(splitCitationText('Range [1866-1874]')).toEqual([
      { type: 'text', text: 'Range ' },
      { type: 'cite', id: '1866' },
      { type: 'cite', id: '1874' },
    ])
  })

  it('turns numeric refs into cite links without rewriting existing markdown links', () => {
    expect(linkifyCitationRefs('See [1] and [2].')).toBe('See [1](cite:1) and [2](cite:2).')
    expect(linkifyCitationRefs('Already [1](cite:1) linked')).toBe('Already [1](cite:1) linked')
    expect(parseCiteHref('cite:3')).toBe('3')
    expect(parseCiteHref('https://example.com')).toBeUndefined()
  })

  it('renumbers visible refs from 1 while keeping real ids in the href', () => {
    expect(linkifyCitationRefs('See [12] then [15] and [12] again')).toBe(
      'See [1](cite:12) then [2](cite:15) and [1](cite:12) again',
    )
  })

  it('splits hyphenated refs into two real citation ids', () => {
    expect(parseCitedIds('See [1866-1874] and [12].')).toEqual(['1866', '1874', '12'])
    expect(linkifyCitationRefs('See [1866-1874] then [12]')).toBe(
      'See [1](cite:1866)[2](cite:1874) then [3](cite:12)',
    )
    expect(linkifyCitationRefs('Keep [f1-90-109] as location')).toBe('Keep [f1-90-109] as location')
    expect(
      resolveMessageCitations('Cited [1866-1874].', [citation('1866'), citation('1874'), citation('12')]).map(
        (item) => item.id,
      ),
    ).toEqual(['1866', '1874'])
  })

  it('splits comma-separated refs into real citation ids', () => {
    expect(parseCitedIds('See [445,401,494,542].')).toEqual(['445', '401', '494', '542'])
    expect(parseCitedIds('See [445, 401，494]。')).toEqual(['445', '401', '494'])
    expect(linkifyCitationRefs('See [445,401,494,542] then [12]')).toBe(
      'See [1](cite:445)[2](cite:401)[3](cite:494)[4](cite:542) then [5](cite:12)',
    )
    expect(splitCitationText('List [445,401]')).toEqual([
      { type: 'text', text: 'List ' },
      { type: 'cite', id: '445' },
      { type: 'cite', id: '401' },
    ])
    expect(
      resolveMessageCitations('Cited [445,401,494].', [
        citation('445'),
        citation('401'),
        citation('494'),
        citation('12'),
      ]).map((item) => item.id),
    ).toEqual(['445', '401', '494'])
  })

  it('strips invented [n] refs when no tool excerpts were tagged', () => {
    expect(stripUnmatchedCitationRefs('老人钓到马林鱼[1]，后又被鲨鱼吃掉[2]。', [])).toBe(
      '老人钓到马林鱼，后又被鲨鱼吃掉。',
    )
    expect(stripUnmatchedCitationRefs('保留[2]去掉[9]。', [citation('2')])).toBe('保留[2]去掉。')
    expect(stripUnmatchedCitationRefs('Range [1866-1874] stays.', [citation('1866'), citation('1874')])).toBe(
      'Range [1866-1874] stays.',
    )
    expect(
      stripUnmatchedCitationRefs('List [445,401,494] stays.', [citation('445'), citation('401'), citation('494')]),
    ).toBe('List [445,401,494] stays.')
    expect(stripUnmatchedCitationRefs('Drop [445,9].', [citation('445')])).toBe('Drop .')
  })
})
