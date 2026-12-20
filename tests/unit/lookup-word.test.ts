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
  visibleLookupRecords,
} from '@/fulltext-translate/unstuck/lookupMark'

describe('buildLookupWordPrompt', () => {
  it('sends the selection and sentence context without repeating the system rules', () => {
    const prompt = buildLookupWordPrompt({
      passage: 'ward',
      language: 'zh-cn',
      uiLanguage: 'zh-CN',
      bookTitle: 'The Silent City',
      nearbyText: 'Before that the bells rang.',
      currentSentence: 'The ward collapsed.',
    })
    expect(prompt).toContain('Write in zh-cn.')
    expect(prompt).toContain('Explain this selection as it is used in the current sentence.')
    expect(prompt).toContain('The Silent City')
    expect(prompt).not.toContain('Book language:')
    expect(prompt).toContain('Before that the bells rang.')
    expect(prompt).toContain('### Current sentence')
    expect(prompt).toContain('The ward collapsed.')
    expect(prompt).toContain('### Selection')
    expect(prompt).toContain('ward')
    expect(prompt).not.toContain('Stop at the first match')
    expect(prompt).not.toContain('coldly /ˈkəʊldli/ adv.')
    expect(prompt).not.toContain('Keep the reply short')
    expect(prompt).not.toContain('Three lines are usual')
    expect(prompt).not.toContain('Write the whole reply in the reply language')
    expect(prompt).not.toContain('do not put a contrasting common sense in parentheses')
  })

  it('keeps the same context shape for the merged card', () => {
    const prompt = buildLookupWordPrompt({
      passage: 'ward',
      language: 'zh-cn',
      uiLanguage: 'en-US',
      currentSentence: 'The ward collapsed.',
    })
    expect(prompt).toContain('Write in zh-cn.')
    expect(prompt).toContain('### Current sentence')
    expect(prompt).toContain('The ward collapsed.')
    expect(prompt).not.toContain('Three lines are usual')
    expect(prompt).not.toContain('Interface language: en-US')
  })

  it('writes the book language when metadata has one', () => {
    const prompt = buildLookupWordPrompt({
      passage: '수절',
      language: 'ja',
      uiLanguage: 'ja',
      bookTitle: '춘향전',
      bookLanguage: 'ko',
      currentSentence: '춘향이가 수절한다는 소문이 나자',
    })
    expect(prompt).toContain('Book language: ko')
    expect(prompt).toContain('춘향전')
    expect(prompt).not.toContain('Keep the whole explanation in Japanese')
  })
})

describe('lookupWordSystemPrompt', () => {
  it('asks the card for this sense and why this word is used', () => {
    const prompt = lookupWordSystemPrompt('zh-Hans', 'zh-cn')
    expect(prompt).toContain('Keep the reply short')
    expect(prompt).toContain('give this sense')
    expect(prompt).toContain('why this word is used here')
    expect(prompt).toContain('add one more sentence only if needed')
    expect(prompt).toContain('Do not contrast a common sense')
    expect(prompt).toContain('Once this sense is clear, do not add what the word does not mean')
    expect(prompt).toContain('explain the form that appears in the sentence')
    expect(prompt).toContain('Keep the whole explanation in Chinese')
    expect(prompt).toContain('coldly /ˈkəʊldli/ adv.')
    expect(prompt).toContain('English IPA goes in slashes')
    expect(prompt).toContain('If the book is Chinese, use tone-marked pinyin with no slashes')
    expect(prompt).toContain('If the book is Japanese, use kana with no slashes, not the Chinese reading of the same character')
    expect(prompt).toContain('Do not wrap kana in slashes')
    expect(prompt).toContain('not a Chinese character as the reading')
    expect(prompt).not.toContain('Do not use a Japanese on-reading or kun-reading')
    expect(prompt).toContain('Do not invent a mixed or patched reading')
    expect(prompt).not.toContain('The book language is Korean')
    expect(prompt).toContain('The source word, pronunciation, and part of speech are all required')
    expect(prompt).toContain('if any one is missing, rewrite the whole reply')
    expect(prompt).toContain('Omit pronunciation when unsure; then still give the source word and part of speech')
    expect(prompt).toContain('do not add a reading to a gloss')
    expect(prompt).toContain('only for a proper name')
    expect(prompt).toContain('Reply language: zh-Hans')
    expect(prompt).toContain('Interface language: zh-cn')
    expect(prompt).toContain('zh-Hans, zh-CN, and zh-cn are the same language')
    expect(prompt).toContain('Stop at the first match')
    expect(prompt).toContain('Do not switch to the interface language')
    expect(prompt).toContain('Write the whole reply in the reply language')
    expect(prompt).toContain('do not switch to the language of the book')
    expect(prompt).toContain('If a later event fixes this sense')
    expect(prompt).not.toContain('Do not spoil')
    expect(prompt).not.toContain('at most two short sentences')
    expect(prompt).not.toContain('Three short lines are usual')
    expect(prompt).not.toContain('Line 1 is the headword and this sense')
    expect(prompt).not.toContain('why this word is used rather than a nearby one')
    expect(prompt).not.toContain('卡住你的是')
  })

  it('uses a Japanese headword that keeps Chinese pinyin off Japanese readings', () => {
    const japanese = lookupWordSystemPrompt('ja', 'ja')
    expect(japanese).toContain('味 wèi')
    expect(japanese).toContain('Do not use a Japanese on-reading or kun-reading')
    expect(japanese).toContain('do not repeat the Hangul source word as the pronunciation')
    expect(japanese).toContain('do not use a Chinese character as the reading')
    expect(japanese).toContain('Do not wrap kana in slashes')
    expect(japanese).toContain('Keep the whole explanation in Japanese')
    expect(japanese).toContain('after the headword, still write in Japanese')
    expect(japanese).toContain('Write the whole reply in the reply language')
  })

  it('uses a Korean headword for Chinese pinyin and Japanese kana', () => {
    const korean = lookupWordSystemPrompt('ko', 'ko')
    expect(korean).toContain('Keep the whole reply in Korean')
    expect(korean).toContain('If the book is Chinese, use tone-marked pinyin with no slashes')
    expect(korean).toContain('If the book is Japanese, use kana with no slashes')
    expect(korean).toContain('give a Korean reading that is not a repeat of the source word')
    expect(korean).toContain('Do not wrap kana in slashes')
    expect(korean).not.toContain('Do not use a Japanese on-reading or kun-reading')
  })

  it('names the book language and its reading when metadata has one', () => {
    const prompt = lookupWordSystemPrompt('ja', 'ja', 'ko')
    expect(prompt).toContain('The book language is Korean')
    expect(prompt).toContain('Do not repeat the Hangul word')
    expect(prompt).toContain('do not use a Chinese character as the reading')
    expect(prompt).toContain('Keep the whole explanation in Japanese')
  })

  it('routes zh-cn and zh-tw to the Chinese headword', () => {
    const simplified = lookupWordSystemPrompt('zh-cn', 'zh-cn')
    const traditional = lookupWordSystemPrompt('zh-tw', 'zh-tw')
    expect(simplified).toContain('not the Chinese reading of the same character')
    expect(traditional).toContain('not the Chinese reading of the same character')
    expect(simplified).not.toContain('味 wèi')
    expect(traditional).not.toContain('Do not use a Japanese on-reading or kun-reading')
  })

  it('locks a non-CJK reply to the reply language after the headword', () => {
    const prompt = lookupWordSystemPrompt('ar', 'ar')
    expect(prompt).toContain('Keep the whole explanation in the reply language')
    expect(prompt).toContain('after the headword, do not switch to the language of the book')
    expect(prompt).toContain('Do not wrap kana in slashes')
  })
})

describe('buildDeeperLookupPrompt', () => {
  it('asks for other uses in the book and later chapters, without defining the word again', () => {
    const prompt = buildDeeperLookupPrompt({
      passage: 'ward',
      language: 'zh-cn',
      uiLanguage: 'zh-CN',
      cardLookup: '结界垮了。',
      currentSentence: 'The ward collapsed.',
    })
    expect(prompt).toContain('next layer')
    expect(prompt).toContain('elsewhere in the book')
    expect(prompt).toContain('later chapters')
    expect(prompt).toContain('Do not define the word again')
    expect(prompt).toContain('Do not give the etymology or the whole word family')
    expect(prompt).toContain('If a later event fixes this sense')
    expect(prompt).toContain('do not invent citation numbers')
    expect(prompt).not.toContain('Do not spoil')
    expect(prompt).not.toContain('easily confused word')
    expect(prompt).not.toContain('not a nearby one')
    expect(prompt).toContain('Do not repeat the card')
    expect(prompt).not.toContain('why the wording is hard')
    expect(prompt).toContain('Card: 结界垮了。')
    expect(prompt).toContain('/pronunciation/')
    expect(prompt).not.toContain('Stop at the first match')
    expect(prompt).toContain('### Current sentence')
    expect(prompt).toContain('The ward collapsed.')
    expect(prompt).toContain('sentence explanation')
  })
})

describe('normalizeLookupWord', () => {
  it('keeps every sentence so a short card can still make the word clear', () => {
    expect(normalizeLookupWord('一。二。三。四。')).toBe('一。二。三。四。')
    expect(normalizeLookupWord('一。二。三。')).toBe('一。二。三。')
  })

  it('joins list lines into one card reply', () => {
    expect(normalizeLookupWord('- 一。\n- 二。\n- 三。\n- 四。')).toBe('一。二。三。四。')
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
  it('keeps one card result after a new lookup', () => {
    const mark = buildLookupMark({
      markId: 'position-1',
      simpleId: 'book-1',
      text: 'ward',
    })
    upsertLookupRecord(mark, { detail: 'brief', lookup: '结界。' })
    upsertLookupRecord(mark, { detail: 'detailed', lookup: '防护结界，在这里指城墙的法术。' })
    expect(mark.markId).toBe('position-1')
    expect(mark.results).toHaveLength(1)
    expect(findLookupRecord(mark)?.lookup).toBe('防护结界，在这里指城墙的法术。')
    upsertLookupRecord(mark, { detail: 'brief', lookup: '防护结界。' })
    expect(mark.results).toHaveLength(1)
    expect(findLookupRecord(mark)?.lookup).toBe('防护结界。')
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
    expect(findLookupRecord(mark)).toBeUndefined()
    expect(visibleLookupRecords(mark)).toHaveLength(1)
    expect(visibleLookupRecords(mark)[0]?.lookup).toBe('结界。')
  })
})
