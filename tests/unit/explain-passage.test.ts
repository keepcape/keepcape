import { describe, expect, it } from 'vitest'
import {
  buildDeeperExplainPrompt,
  buildExplainPassagePrompt,
  clipNearbyText,
  clipUnstuckPassage,
  normalizeExplainPassage,
  UNSTUCK_MAX_SOURCE_CHARS,
} from '@/fulltext-translate/unstuck/explainPassage'
import { pickBookBlurb } from '@/fulltext-translate/unstuck/collectExplainContext'
import {
  buildExplainMark,
  computeExplainMarkId,
  findExplainRecord,
  upsertExplainRecord,
} from '@/fulltext-translate/unstuck/explainMark'

describe('clipUnstuckPassage', () => {
  it('keeps a short passage intact', () => {
    expect(clipUnstuckPassage('  Why did the ward fail?  ')).toBe('Why did the ward fail?')
  })

  it('does not send a whole-book excerpt', () => {
    const clipped = clipUnstuckPassage('字'.repeat(UNSTUCK_MAX_SOURCE_CHARS + 80))
    expect(clipped.length).toBe(UNSTUCK_MAX_SOURCE_CHARS)
  })
})

describe('clipNearbyText', () => {
  it('keeps only text around the selection', () => {
    const nearby = clipNearbyText('AAA selected BBB', 4, 12, 4)
    expect(nearby).toContain('AAA')
    expect(nearby).toContain('BBB')
    expect(nearby).not.toContain('selected')
  })
})

describe('pickBookBlurb', () => {
  it('prefers manual abstract and background over file description', () => {
    const blurb = pickBookBlurb(
      { abstract: 'Shelf blurb', backgroundInfo: 'Qing dynasty', aiMetadata: { abstract: 'AI blurb' } },
      'File description',
    )
    expect(blurb.abstract).toBe('Shelf blurb')
    expect(blurb.backgroundInfo).toBe('Qing dynasty')
  })

  it('falls back to file description when the shelf has no abstract', () => {
    expect(pickBookBlurb(undefined, 'File description').abstract).toBe('File description')
  })
})

describe('buildExplainPassagePrompt', () => {
  it('asks for a brief in-place explanation with book background', () => {
    const prompt = buildExplainPassagePrompt({
      passage: 'The ward collapsed.',
      language: 'zh-cn',
      bookTitle: 'The Silent City',
      abstract: 'A city loses its last ward.',
      nearbyText: 'Before that the bells rang.',
    })
    expect(prompt).toContain('1 to 2 short sentences')
    expect(prompt).toContain('Do not summarize the rest of the book')
    expect(prompt).toContain('The Silent City')
    expect(prompt).toContain('A city loses its last ward.')
    expect(prompt).toContain('Before that the bells rang.')
    expect(prompt).toContain('The ward collapsed.')
  })

  it('asks for a longer answer in detailed mode', () => {
    const prompt = buildExplainPassagePrompt({
      passage: 'The ward collapsed.',
      language: 'zh-cn',
      detail: 'detailed',
    })
    expect(prompt).toContain('6 to 10 short sentences')
  })
})

describe('buildDeeperExplainPrompt', () => {
  it('asks to go deeper without a book summary', () => {
    const prompt = buildDeeperExplainPrompt({
      passage: 'The ward collapsed.',
      language: 'zh-cn',
      briefExplanation: 'The last protection failed.',
    })
    expect(prompt).toContain('wants to go deeper')
    expect(prompt).toContain('The last protection failed.')
    expect(prompt).toContain('The ward collapsed.')
  })
})

describe('computeExplainMarkId', () => {
  it('is the same for one book and clipped passage, ignoring detail', () => {
    const left = computeExplainMarkId('book-1', '  Why did the ward fail?  ')
    const right = computeExplainMarkId('book-1', 'Why did the ward fail?')
    expect(left).toBe(right)
    expect(left).not.toBe(computeExplainMarkId('book-2', 'Why did the ward fail?'))
  })

  it('clips long passages before hashing', () => {
    const long = '字'.repeat(UNSTUCK_MAX_SOURCE_CHARS + 80)
    expect(computeExplainMarkId('book-1', long)).toBe(
      computeExplainMarkId('book-1', long.slice(0, UNSTUCK_MAX_SOURCE_CHARS)),
    )
  })
})

describe('upsertExplainRecord', () => {
  it('keeps brief and detailed on the same mark', () => {
    const mark = buildExplainMark({ simpleId: 'book-1', text: 'The ward collapsed.' })
    upsertExplainRecord(mark, { detail: 'brief', explanation: '最后的防护失效了。' })
    upsertExplainRecord(mark, { detail: 'detailed', explanation: '城中最后一道结界垮了。' })
    expect(mark.results).toHaveLength(2)
    expect(findExplainRecord(mark, 'brief')?.explanation).toBe('最后的防护失效了。')
    expect(findExplainRecord(mark, 'detailed')?.explanation).toBe('城中最后一道结界垮了。')
    upsertExplainRecord(mark, { detail: 'brief', explanation: '结界已经守不住了。' })
    expect(mark.results).toHaveLength(2)
    expect(findExplainRecord(mark, 'brief')?.explanation).toBe('结界已经守不住了。')
    expect(findExplainRecord(mark, 'detailed')?.explanation).toBe('城中最后一道结界垮了。')
  })

  it('uses the same markId for the same book and text', () => {
    const first = buildExplainMark({ simpleId: 'book-1', text: 'The ward collapsed.' })
    const second = buildExplainMark({ simpleId: 'book-1', text: 'The ward collapsed.' })
    expect(first.markId).toBe(second.markId)
    expect(first.markId).toBe(computeExplainMarkId('book-1', 'The ward collapsed.'))
  })
})

describe('normalizeExplainPassage', () => {
  it('keeps at most two sentences in brief mode', () => {
    const text = normalizeExplainPassage('一。二。三。四。')
    expect(text).toBe('一。二。')
  })

  it('keeps more sentences in detailed mode', () => {
    const text = normalizeExplainPassage('一。二。三。四。五。六。七。', 'detailed')
    expect(text).toBe('一。二。三。四。五。六。七。')
  })
})
