import { describe, expect, it } from 'vitest'
import {
  buildDeeperLookupPrompt,
  buildLookupWordPrompt,
  lookupWordSystemPrompt,
  normalizeLookupWord,
} from '@/fulltext-translate/unstuck/lookupWord'
import {
  applyLookupCitation,
  buildLookupMark,
  findLookupRecord,
  lookupMarkToCitation,
  upsertLookupRecord,
} from '@/fulltext-translate/unstuck/lookupMark'

describe('buildLookupWordPrompt', () => {
  it('asks for a brief dictionary gloss in context', () => {
    const prompt = buildLookupWordPrompt({
      passage: 'The ward collapsed.',
      language: 'zh-cn',
      bookTitle: 'The Silent City',
      nearbyText: 'Before that the bells rang.',
    })
    expect(prompt).toContain('at most two short sentences')
    expect(prompt).toContain('at most one hard word')
    expect(prompt).toContain('part of speech')
    expect(prompt).toContain('immediately after the word')
    expect(prompt).toContain('卡住你的是')
    expect(prompt).toContain('The Silent City')
    expect(prompt).toContain('Before that the bells rang.')
    expect(prompt).toContain('The ward collapsed.')
    expect(prompt).toContain('Do not spoil later plot')
    expect(prompt).toContain('tone-marked pinyin')
    expect(prompt).not.toContain('same sentence as the meaning')
  })

  it('asks for a longer lexical explanation in detailed mode', () => {
    const prompt = buildLookupWordPrompt({
      passage: 'ward',
      language: 'zh-cn',
      detail: 'detailed',
    })
    expect(prompt).toContain('at most 3 short lines')
    expect(prompt).toContain('one collocation')
    expect(prompt).toContain('IPA for English')
    expect(prompt).toContain('Do not invent one')
  })
})

describe('lookupWordSystemPrompt', () => {
  it('asks for pronunciation in both brief and detailed answers', () => {
    expect(lookupWordSystemPrompt('brief')).toContain('immediately after that word')
    expect(lookupWordSystemPrompt('detailed')).toContain('immediately after the word')
    expect(lookupWordSystemPrompt('brief')).toContain('Do not invent one')
  })
})

describe('buildDeeperLookupPrompt', () => {
  it('asks to expand a short gloss without summarizing the book', () => {
    const prompt = buildDeeperLookupPrompt({
      passage: 'The ward collapsed.',
      language: 'zh-cn',
      briefLookup: '结界垮了。',
    })
    expect(prompt).toContain('next layer')
    expect(prompt).toContain('Do not repeat the card')
    expect(prompt).toContain('Do not open by saying the card was already shown')
    expect(prompt).not.toContain('why the wording is hard')
    expect(prompt).toContain('Brief: 结界垮了。')
    expect(prompt).toContain('Do not summarize the whole book')
    expect(prompt).toContain('kana for Japanese')
    expect(prompt).toContain('immediately after that word')
  })
})

describe('normalizeLookupWord', () => {
  it('keeps at most two sentences in brief mode', () => {
    expect(normalizeLookupWord('一。二。三。四。')).toBe('一。二。')
  })

  it('keeps one sentence for a word and at most three lines when detailed', () => {
    expect(normalizeLookupWord('一。二。三。', 'brief', 'ward')).toBe('一。')
    expect(normalizeLookupWord('一。二。三。四。五。六。七。', 'detailed')).toBe('一。\n二。\n三。')
  })
})

describe('applyLookupCitation', () => {
  it('stores the toc url and reads it back into a citation', () => {
    const mark = buildLookupMark({
      markId: 'position-1',
      simpleId: 'book-1',
      text: 'ward',
    })
    applyLookupCitation(mark, {
      id: '1',
      simpleId: 'book-1',
      resourceTitle: 'The Silent City',
      navPointTitle: 'Section 2',
      navUrl: ' ch.xhtml#s2 ',
    })
    expect(mark.navUrl).toBe('ch.xhtml#s2')
    expect(lookupMarkToCitation(mark, 'book-1').navUrl).toBe('ch.xhtml#s2')
  })
})

describe('upsertLookupRecord', () => {
  it('keeps brief and detailed on the same position mark', () => {
    const mark = buildLookupMark({
      markId: 'position-1',
      simpleId: 'book-1',
      text: 'ward',
    })
    upsertLookupRecord(mark, { detail: 'brief', lookup: '结界。' })
    upsertLookupRecord(mark, { detail: 'detailed', lookup: '防护结界，在这里指城墙的法术。' })
    expect(mark.markId).toBe('position-1')
    expect(mark.results).toHaveLength(2)
    expect(findLookupRecord(mark, 'brief')?.lookup).toBe('结界。')
    upsertLookupRecord(mark, { detail: 'brief', lookup: '防护结界。' })
    expect(mark.results).toHaveLength(2)
    expect(findLookupRecord(mark, 'brief')?.lookup).toBe('防护结界。')
  })

  it('ignores a cached gloss from an older prompt', () => {
    const mark = buildLookupMark({
      markId: 'position-1',
      simpleId: 'book-1',
      text: 'ward',
    })
    mark.results = [{
      id: 'old',
      detail: 'brief',
      lookup: '结界。',
      updatedAt: 1,
    }]
    expect(findLookupRecord(mark, 'brief')).toBeUndefined()
  })
})
