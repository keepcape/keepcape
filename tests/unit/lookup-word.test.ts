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
      uiLanguage: 'zh-CN',
      bookTitle: 'The Silent City',
      nearbyText: 'Before that the bells rang.',
    })
    expect(prompt).toContain('at most two short sentences')
    expect(prompt).toContain('at most one hard word')
    expect(prompt).toContain('part of speech')
    expect(prompt).toContain('immediately after the word')
    expect(prompt).toContain('only for a proper name')
    expect(prompt).toContain('Reply language: zh-cn')
    expect(prompt).toContain('Interface language: zh-CN')
    expect(prompt).toContain('zh-CN and zh-cn are the same language')
    expect(prompt).toContain('Stop at the first match')
    expect(prompt).toContain('Do not say which situation you chose')
    expect(prompt).toContain('Do not translate into zh-CN')
    expect(prompt).toContain('卡住你的是')
    expect(prompt).toContain('The Silent City')
    expect(prompt).toContain('Before that the bells rang.')
    expect(prompt).toContain('The ward collapsed.')
    expect(prompt).toContain('If a later event fixes this sense')
    expect(prompt).not.toContain('Do not spoil')
    expect(prompt).toContain('tone-marked pinyin')
    expect(prompt).toContain('reading aid')
    expect(prompt).not.toContain('same sentence as the meaning')
  })

  it('asks for a longer lexical explanation in detailed mode', () => {
    const prompt = buildLookupWordPrompt({
      passage: 'ward',
      language: 'zh-cn',
      uiLanguage: 'en-US',
      detail: 'detailed',
    })
    expect(prompt).toContain('at most 3 short lines')
    expect(prompt).toContain('one collocation')
    expect(prompt).toContain('register or era')
    expect(prompt).toContain('Skip the example unless the sense depends on a collocation')
    expect(prompt).toContain('IPA for English')
    expect(prompt).toContain('Do not invent one')
    expect(prompt).toContain('Interface language: en-US')
  })
})

describe('lookupWordSystemPrompt', () => {
  it('states both pronunciation timings so they do not cancel each other', () => {
    const brief = lookupWordSystemPrompt('brief', 'en', 'zh-CN')
    const detailed = lookupWordSystemPrompt('detailed', 'en', 'zh-CN')
    expect(brief).toContain('immediately after the word')
    expect(brief).toContain('only for a proper name')
    expect(brief).toContain('Do not invent one')
    expect(brief).toContain('Reply language: en')
    expect(detailed).toContain('immediately after the word')
    expect(detailed).toContain('only for a proper name')
    expect(detailed).toContain('one collocation')
    expect(detailed).toContain('register or era')
  })
})

describe('buildDeeperLookupPrompt', () => {
  it('asks to expand a short gloss without summarizing the book', () => {
    const prompt = buildDeeperLookupPrompt({
      passage: 'The ward collapsed.',
      language: 'zh-cn',
      uiLanguage: 'zh-CN',
      briefLookup: '结界垮了。',
    })
    expect(prompt).toContain('next layer')
    expect(prompt).toContain('easily confused word')
    expect(prompt).toContain('later chapters')
    expect(prompt).toContain('Do not lay out the whole word family')
    expect(prompt).toContain('Do not give the etymology')
    expect(prompt).toContain('not the usual one')
    expect(prompt).toContain('If a later event fixes this sense')
    expect(prompt).not.toContain('Do not spoil')
    expect(prompt).toContain('Do not repeat the card')
    expect(prompt).toContain('Do not open by saying the card was already shown')
    expect(prompt).not.toContain('why the wording is hard')
    expect(prompt).toContain('Brief: 结界垮了。')
    expect(prompt).toContain('kana for Japanese')
    expect(prompt).toContain('immediately after that word')
    expect(prompt).toContain('Do not say which situation you chose')
  })
})

describe('normalizeLookupWord', () => {
  it('keeps at most two sentences in brief mode', () => {
    expect(normalizeLookupWord('一。二。三。四。')).toBe('一。二。')
  })

  it('keeps one sentence for a word and at most three lines when detailed', () => {
    expect(normalizeLookupWord('一。二。三。', 'brief', 'ward')).toBe('一。')
    expect(normalizeLookupWord('一。二。三。', 'brief', '一二三四')).toBe('一。')
    expect(normalizeLookupWord('一。二。三。', 'brief', '一二三四五六七八')).toBe('一。二。')
    expect(normalizeLookupWord('一。二。三。', 'brief', 'あいうえおかきく')).toBe('一。二。')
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
