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

  it('keeps the same context shape in detailed mode', () => {
    const prompt = buildLookupWordPrompt({
      passage: 'ward',
      language: 'zh-cn',
      uiLanguage: 'en-US',
      detail: 'detailed',
      currentSentence: 'The ward collapsed.',
    })
    expect(prompt).toContain('Write in zh-cn.')
    expect(prompt).toContain('### Current sentence')
    expect(prompt).toContain('The ward collapsed.')
    expect(prompt).not.toContain('Three lines are usual')
    expect(prompt).not.toContain('Interface language: en-US')
  })
})

describe('lookupWordSystemPrompt', () => {
  it('keeps brief rules, headword, and pronunciation in the system prompt', () => {
    const brief = lookupWordSystemPrompt('brief', 'zh-Hans', 'zh-cn')
    const detailed = lookupWordSystemPrompt('detailed', 'en', 'zh-CN')
    expect(brief).toContain('Keep the reply short')
    expect(brief).toContain('why this word is used here')
    expect(brief).toContain('add another sentence or two only if needed')
    expect(brief).toContain('coldly /ˈkəʊldli/ adv.')
    expect(brief).toContain('English IPA goes in slashes')
    expect(brief).toContain('If the book is Chinese, use tone-marked pinyin with no slashes')
    expect(brief).toContain('If the book is Japanese, use kana with no slashes, not the Chinese reading of the same character')
    expect(brief).not.toContain('Do not use a Japanese on-reading or kun-reading')
    expect(brief).toContain('Do not invent a mixed or patched reading')
    expect(brief).toContain('The source word, pronunciation, and part of speech are all required')
    expect(brief).toContain('if any one is missing, rewrite the whole reply')
    expect(brief).toContain('Omit pronunciation when unsure; then still give the source word and part of speech')
    expect(brief).toContain('do not add a reading to a gloss')
    expect(brief).toContain('only for a proper name')
    expect(brief).toContain('Reply language: zh-Hans')
    expect(brief).toContain('Interface language: zh-cn')
    expect(brief).toContain('zh-Hans, zh-CN, and zh-cn are the same language')
    expect(brief).toContain('Stop at the first match')
    expect(brief).toContain('Do not switch to the interface language')
    expect(brief).toContain('Write the whole reply in the reply language')
    expect(brief).toContain('do not switch to the language of the book')
    expect(brief).toContain('If a later event fixes this sense')
    expect(brief).not.toContain('Do not spoil')
    expect(brief).not.toContain('at most two short sentences')
    expect(brief).not.toContain('Three short lines are usual')
    expect(brief).not.toContain('卡住你的是')
    expect(detailed).toContain('Three short lines are usual')
    expect(detailed).toContain('why this word is used rather than a nearby one')
    expect(detailed).toContain('register only when it changes the sense')
    expect(detailed).toContain('Line 1 is the headword and this sense')
    expect(detailed).toContain('Line 1 keeps only this sense')
    expect(detailed).toContain('do not put a contrasting common sense in parentheses')
    expect(detailed).toContain('Write the whole reply in the reply language')
    expect(detailed).toContain('coldly /ˈkəʊldli/ adv.')
    expect(detailed).toContain('Chinese uses tone-marked pinyin with no slashes')
    expect(detailed).not.toContain('Do not use a Japanese on-reading or kun-reading')
    expect(detailed).not.toContain('Keep the reply short')
    expect(detailed).not.toContain('at most 3 short lines')
  })

  it('uses a Japanese headword that keeps Chinese pinyin off Japanese readings', () => {
    const japanese = lookupWordSystemPrompt('brief', 'ja', 'ja')
    expect(japanese).toContain('味 wèi')
    expect(japanese).toContain('Do not use a Japanese on-reading or kun-reading')
    expect(japanese).toContain('do not repeat the Hangul source word as the pronunciation')
    expect(japanese).toContain('Write the whole reply in the reply language')
  })

  it('uses a Korean headword for Chinese pinyin and Japanese kana', () => {
    const korean = lookupWordSystemPrompt('detailed', 'ko', 'ko')
    expect(korean).toContain('Keep the whole reply in Korean')
    expect(korean).toContain('If the book is Chinese, use tone-marked pinyin with no slashes')
    expect(korean).toContain('If the book is Japanese, use kana with no slashes')
    expect(korean).toContain('give a Korean reading that is not a repeat of the source word')
    expect(korean).not.toContain('Do not use a Japanese on-reading or kun-reading')
  })

  it('routes zh-cn and zh-tw to the Chinese headword', () => {
    const simplified = lookupWordSystemPrompt('brief', 'zh-cn', 'zh-cn')
    const traditional = lookupWordSystemPrompt('brief', 'zh-tw', 'zh-tw')
    expect(simplified).toContain('not the Chinese reading of the same character')
    expect(traditional).toContain('not the Chinese reading of the same character')
    expect(simplified).not.toContain('味 wèi')
    expect(traditional).not.toContain('Do not use a Japanese on-reading or kun-reading')
  })
})

describe('buildDeeperLookupPrompt', () => {
  it('asks to expand a short gloss without summarizing the book', () => {
    const prompt = buildDeeperLookupPrompt({
      passage: 'ward',
      language: 'zh-cn',
      uiLanguage: 'zh-CN',
      briefLookup: '结界垮了。',
      currentSentence: 'The ward collapsed.',
    })
    expect(prompt).toContain('next layer')
    expect(prompt).toContain('easily confused word')
    expect(prompt).toContain('later chapters')
    expect(prompt).toContain('Do not give the etymology or the whole word family')
    expect(prompt).toContain('not a nearby one')
    expect(prompt).toContain('If a later event fixes this sense')
    expect(prompt).not.toContain('Do not spoil')
    expect(prompt).toContain('Do not repeat the card')
    expect(prompt).not.toContain('why the wording is hard')
    expect(prompt).toContain('Brief: 结界垮了。')
    expect(prompt).toContain('/pronunciation/')
    expect(prompt).not.toContain('Stop at the first match')
    expect(prompt).toContain('### Current sentence')
    expect(prompt).toContain('The ward collapsed.')
    expect(prompt).toContain('sentence explanation')
  })
})

describe('normalizeLookupWord', () => {
  it('keeps every brief sentence so a short reply can still make the word clear', () => {
    expect(normalizeLookupWord('一。二。三。四。')).toBe('一。二。三。四。')
    expect(normalizeLookupWord('一。二。三。', 'brief')).toBe('一。二。三。')
  })

  it('keeps detailed lines without a hard three-line cut', () => {
    expect(normalizeLookupWord('- 一。\n- 二。\n- 三。\n- 四。', 'detailed')).toBe('一。\n二。\n三。\n四。')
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
