import { describe, expect, it } from 'vitest'
import {
  buildDeeperExplainPrompt,
  buildExplainPassagePrompt,
  clipCurrentSentence,
  clipNearbyText,
  clipUnstuckPassage,
  explainPassageSystemPrompt,
  normalizeExplainPassage,
  UNSTUCK_MAX_SOURCE_CHARS,
} from '@/fulltext-translate/unstuck/explainPassage'
import { chooseExplainBlurb, pickBookBlurb, resolveSelectionNav } from '@/fulltext-translate/unstuck/collectExplainContext'
import {
  applyExplainCitation,
  buildExplainMark,
  computeExplainMarkId,
  explainMarkToCitation,
  findExplainRecord,
  upsertExplainRecord,
  visibleExplainRecords,
} from '@/fulltext-translate/unstuck/explainMark'
import type { Reader } from '@foxycape/core/kernal'

describe('clipUnstuckPassage', () => {
  it('keeps a short passage intact', () => {
    expect(clipUnstuckPassage('  Why did the ward fail?  ')).toBe('Why did the ward fail?')
  })

  it('does not send a whole-book excerpt', () => {
    const clipped = clipUnstuckPassage('字'.repeat(UNSTUCK_MAX_SOURCE_CHARS + 80))
    expect(clipped.length).toBe(UNSTUCK_MAX_SOURCE_CHARS)
  })
})

describe('clipCurrentSentence', () => {
  it('returns the sentence that contains the selected word', () => {
    const text = 'Before that the bells rang. The ward collapsed. After that they ran.'
    const start = text.indexOf('ward')
    expect(clipCurrentSentence(text, start, start + 4)).toBe('The ward collapsed.')
  })

  it('keeps the selected word inside a sentence with no earlier boundary', () => {
    const text = 'The ward collapsed. Next came the bells.'
    expect(clipCurrentSentence(text, 4, 8)).toBe('The ward collapsed.')
  })

  it('does not split decimals or abbreviations inside the current sentence', () => {
    expect(clipCurrentSentence('Ask Dr. Smith about the ward now.', 24, 28)).toBe(
      'Ask Dr. Smith about the ward now.',
    )
  })

  it('returns the whole sentence when the selection is already that sentence', () => {
    const text = 'The ward collapsed.'
    expect(clipCurrentSentence(text, 0, text.length)).toBe('The ward collapsed.')
  })
})

describe('clipNearbyText', () => {
  it('keeps only text around the selection', () => {
    const nearby = clipNearbyText('AAA selected BBB', 4, 12, 4)
    expect(nearby).toContain('AAA')
    expect(nearby).toContain('BBB')
    expect(nearby).not.toContain('selected')
  })

  it('counts a CJK character as two bytes and an English letter as one', () => {
    const han = '汉'.repeat(6)
    const tail = '后'.repeat(6)
    const chinese = clipNearbyText(`${han}选${tail}`, han.length, han.length + 1, 8)
    expect(chinese).toBe('汉汉汉汉\n…\n后后后后')

    const english = clipNearbyText(`${'abcdefghij'}X${'klmnopqrst'}`, 10, 11, 8)
    expect(english).toBe('cdefghij\n…\nklmnopqr')
  })

  it('drops a leading fragment when the before window starts mid-sentence', () => {
    const before = 'partial sentence here. Keep this sentence.'
    const nearby = clipNearbyText(`${before}SEL`, before.length, before.length + 3, 30)
    expect(nearby).toBe('Keep this sentence.')
  })

  it('keeps the first sentence when the before window starts after a sentence end', () => {
    const before = 'Done. Keep this sentence.'
    const nearby = clipNearbyText(`${before}SEL`, before.length, before.length + 3, 20)
    expect(nearby).toBe('Keep this sentence.')
  })

  it('keeps every sentence when the before window starts at the document start', () => {
    const before = 'Done. Keep this sentence.'
    const nearby = clipNearbyText(`${before}SEL`, before.length, before.length + 3, 1000)
    expect(nearby).toBe('Done. Keep this sentence.')
  })

  it('drops a trailing fragment after the last sentence end', () => {
    const after = 'Complete sentence. Trailing fragment without end'
    expect(clipNearbyText(`SEL${after}`, 0, 3, 1000)).toBe('Complete sentence.')
  })

  it('keeps a hard cut when the window has no sentence end', () => {
    const nearby = clipNearbyText('abcdefghijSELklmnopqrst', 10, 13, 4)
    expect(nearby).toBe('ghij\n…\nklmn')
  })

  it('does not split decimals, abbreviations, or a period before a lowercase letter', () => {
    expect(clipNearbyText('SELpi is 3.1415926535', 0, 3, 12)).toBe('pi is 3.1415')
    expect(clipNearbyText('SELAsk Dr. Smith about it now.', 0, 3, 1000)).toBe(
      'Ask Dr. Smith about it now.',
    )
    expect(clipNearbyText('SELSee the end. then more. Tail fragment', 0, 3, 1000)).toBe(
      'See the end. then more.',
    )
  })

  it('splits after a year when the next sentence starts with a capital', () => {
    const after = 'It ended in 1998. Next year came later and more words'
    expect(clipNearbyText(`SEL${after}`, 0, 3, 1000)).toBe('It ended in 1998.')
  })

  it('does not let a run of newlines use up the byte budget', () => {
    const newlines = '\n'.repeat(50)
    const start = 'BEFORE'.length + newlines.length
    const nearby = clipNearbyText(`BEFORE${newlines}SEL${newlines}AFTER`, start, start + 3, 10)
    expect(nearby).toBe('BEFORE\n…\nAFTER')
  })

  it('falls back to the hard cut when sentence alignment leaves no visible text', () => {
    const before = 'partial sentence here.'
    const nearby = clipNearbyText(`${before}SEL`, before.length, before.length + 3, 10)
    expect(nearby).toBe('ence here.')
  })

  it('keeps a closing quote on the sentence and leaves the next opening quote behind', () => {
    expect(clipNearbyText('SELHe said yes.” Then the leftover fragment', 0, 3, 1000)).toBe(
      'He said yes.”',
    )
    expect(clipNearbyText('SELEnd. “Next starts here and continues', 0, 3, 1000)).toBe('End.')
  })

  it('treats a run of sentence punctuation as one boundary', () => {
    expect(clipNearbyText('SELReally?! More text without end', 0, 3, 1000)).toBe('Really?!')
    expect(clipNearbyText('SELWait... More text without end', 0, 3, 1000)).toBe('Wait...')
  })

  it('does not treat a horizontal ellipsis as a sentence end', () => {
    expect(clipNearbyText('SEL他说……后来还有半句没有结束', 0, 3, 1000)).toBe(
      '他说……后来还有半句没有结束',
    )
  })

  it('does not cut an emoji in half when the budget is short', () => {
    const emoji = '😀'
    const start = emoji.length
    expect(clipNearbyText(`${emoji}SEL`, start, start + 3, 2)).toBe('')
    expect(clipNearbyText(`${emoji}SEL`, start, start + 3, 4)).toBe(emoji)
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

describe('chooseExplainBlurb', () => {
  it('uses a generated reading background before the file description', () => {
    const blurb = chooseExplainBlurb(undefined, 'File description', {
      abstract: 'Generated synopsis',
      backgroundInfo: 'Generated background',
    })
    expect(blurb.abstract).toBe('Generated synopsis')
    expect(blurb.backgroundInfo).toBe('Generated background')
  })

  it('keeps a shelf abstract ahead of the generated background', () => {
    const blurb = chooseExplainBlurb(
      { abstract: 'Shelf blurb' },
      'File description',
      { abstract: 'Generated synopsis', backgroundInfo: 'Qing dynasty' },
    )
    expect(blurb.abstract).toBe('Shelf blurb')
    expect(blurb.backgroundInfo).toBe('')
  })

  it('uses the file description only when metadata and reading background are empty', () => {
    expect(
      chooseExplainBlurb(undefined, 'File description', { abstract: '', backgroundInfo: '' }).abstract,
    ).toBe('File description')
  })
})

describe('buildExplainPassagePrompt', () => {
  it('sends the passage and sentence context without repeating the system rules', () => {
    const prompt = buildExplainPassagePrompt({
      passage: 'ward collapsed',
      language: 'zh-cn',
      uiLanguage: 'ja',
      bookTitle: 'The Silent City',
      abstract: 'A city loses its last ward.',
      nearbyText: 'Before that the bells rang.',
      currentSentence: 'The ward collapsed.',
    })
    expect(prompt).toContain('Write in zh-cn.')
    expect(prompt).toContain('Explain the selected passage. Nearby text is context only.')
    expect(prompt).toContain('The Silent City')
    expect(prompt).toContain('A city loses its last ward.')
    expect(prompt).toContain('Before that the bells rang.')
    expect(prompt).toContain('### Current sentence')
    expect(prompt).toContain('The ward collapsed.')
    expect(prompt).toContain('### Passage')
    expect(prompt).toContain('ward collapsed')
    expect(prompt).not.toContain('1 to 2 short sentences')
    expect(prompt).not.toContain('at most 3 short lines')
    expect(prompt).not.toContain('Stop at the first match')
    expect(prompt).not.toContain('Say directly what this passage is saying')
    expect(prompt).not.toContain('Do not talk about the reader being stuck')
  })

  it('writes the book language when metadata has one', () => {
    const prompt = buildExplainPassagePrompt({
      passage: 'The ward collapsed.',
      language: 'ja',
      uiLanguage: 'ja',
      bookTitle: 'The Silent City',
      bookLanguage: 'en',
      currentSentence: 'The ward collapsed.',
    })
    expect(prompt).toContain('Book language: en')
    expect(prompt).not.toContain('### Current sentence')
  })
})

describe('explainPassageSystemPrompt', () => {
  it('asks the card to say what the passage is saying and stop when clear', () => {
    const prompt = explainPassageSystemPrompt('zh-Hans', 'zh-cn')
    expect(prompt).toContain('Say directly what this passage is saying')
    expect(prompt).toContain('Do not stop at a translation')
    expect(prompt).toContain('Do not give a dictionary entry')
    expect(prompt).toContain('Do not give a pronunciation by default')
    expect(prompt).toContain('Write the whole reply in the reply language')
    expect(prompt).toContain('Use nearby text only to fill an omitted subject')
    expect(prompt).toContain('Do not explain the nearby block itself')
    expect(prompt).toContain('A translation alone is not an explanation')
    expect(prompt).toContain('Do not retell the passage action by action')
    expect(prompt).toContain('Do not present a later event as if it came before')
    expect(prompt).toContain('Reply language: zh-Hans')
    expect(prompt).toContain('Interface language: zh-cn')
    expect(prompt).toContain('Do not switch to the interface language')
    expect(prompt).not.toContain('Start with the selected passage')
    expect(prompt).not.toContain('Do not give a pronunciation on this card by default')
    expect(prompt).not.toContain('Give a pronunciation only for a proper name')
    expect(prompt).not.toContain('1 to 2 short sentences')
    expect(prompt).not.toContain('at most 3 short lines')
    expect(prompt).not.toContain('When the first or third match applies')
    expect(prompt).not.toContain('Line 1: what this sentence is actually saying')
  })
})

describe('buildDeeperExplainPrompt', () => {
  it('asks to go deeper without a book summary', () => {
    const prompt = buildDeeperExplainPrompt({
      passage: 'The ward collapsed.',
      language: 'zh-cn',
      uiLanguage: 'ja',
      cardExplanation: 'The last protection failed.',
    })
    expect(prompt).toContain('already saw the card')
    expect(prompt).toContain('Do not repeat the card')
    expect(prompt).toContain('later chapter\'s identity or outcome')
    expect(prompt).toContain('Stop at the first match')
    expect(prompt).not.toContain('Do not spoil')
    expect(prompt).toContain('Do not open by saying the card was already shown')
    expect(prompt).not.toContain('still does not understand')
    expect(prompt).not.toContain('why this passage is hard')
    expect(prompt).toContain('Card: The last protection failed.')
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
  it('keeps one card result after a new explanation', () => {
    const mark = buildExplainMark({ simpleId: 'book-1', text: 'The ward collapsed.' })
    upsertExplainRecord(mark, { detail: 'brief', explanation: '最后的防护失效了。' })
    upsertExplainRecord(mark, { detail: 'detailed', explanation: '城中最后一道结界垮了。' })
    expect(mark.results).toHaveLength(1)
    expect(findExplainRecord(mark)?.explanation).toBe('城中最后一道结界垮了。')
    upsertExplainRecord(mark, { detail: 'brief', explanation: '结界已经守不住了。' })
    expect(mark.results).toHaveLength(1)
    expect(findExplainRecord(mark)?.explanation).toBe('结界已经守不住了。')
  })

  it('ignores a cached explanation from an older prompt', () => {
    const mark = buildExplainMark({ simpleId: 'book-1', text: 'The ward collapsed.' })
    mark.results = [{
      id: 'old',
      detail: 'brief',
      explanation: '结界垮了。',
      updatedAt: 1,
    }]
    expect(findExplainRecord(mark)).toBeUndefined()
    expect(visibleExplainRecords(mark)).toHaveLength(1)
    expect(visibleExplainRecords(mark)[0]?.explanation).toBe('结界垮了。')
  })

  it('uses the same markId for the same book and text', () => {
    const first = buildExplainMark({ simpleId: 'book-1', text: 'The ward collapsed.' })
    const second = buildExplainMark({ simpleId: 'book-1', text: 'The ward collapsed.' })
    expect(first.markId).toBe(second.markId)
    expect(first.markId).toBe(computeExplainMarkId('book-1', 'The ward collapsed.'))
  })
})

describe('resolveSelectionNav', () => {
  const readerWith = (provider: object) =>
    ({ getRenderer: () => ({ navPointProvider: provider }) }) as unknown as Reader

  it('uses the toc entry that contains the selection', async () => {
    const element = document.createElement('p')
    const range = document.createRange()
    range.selectNodeContents(element)
    let target: Element | number | undefined
    const nav = await resolveSelectionNav({
      reader: readerWith({
        getNavPoint: async (_url: string, next: Element | number) => {
          target = next
          return { url: 'ch.xhtml#s2', title: 'Section 2' }
        },
        getCurrentNavPoint: async () => ({ url: 'ch.xhtml', title: 'Chapter' }),
      }),
      range,
      url: 'ch.xhtml',
      pageNumber: 4,
    })
    expect(target).toBe(element)
    expect(nav).toEqual({ navUrl: 'ch.xhtml#s2', navTitle: 'Section 2' })
  })

  it('uses the page number when the range has no element', async () => {
    let target: Element | number | undefined
    const nav = await resolveSelectionNav({
      reader: readerWith({
        getNavPoint: async (_url: string, next: Element | number) => {
          target = next
          return { url: '3', title: 'Page 3' }
        },
      }),
      range: null,
      url: '3',
      pageNumber: 3,
    })
    expect(target).toBe(3)
    expect(nav.navUrl).toBe('3')
  })

  it('falls back to the visible chapter when the selection cannot be resolved', async () => {
    const nav = await resolveSelectionNav({
      reader: readerWith({
        getNavPoint: async () => {
          throw new Error('missing')
        },
        getCurrentNavPoint: async () => ({ url: 'ch.xhtml#s1', title: 'Section 1' }),
      }),
      range: null,
      url: 'ch.xhtml',
      pageNumber: 1,
    })
    expect(nav).toEqual({ navUrl: 'ch.xhtml#s1', navTitle: 'Section 1' })
  })
})

describe('applyExplainCitation', () => {
  it('stores the toc url and reads it back into a citation', () => {
    const mark = buildExplainMark({ simpleId: 'book-1', text: 'The ward collapsed.' })
    applyExplainCitation(mark, {
      id: '1',
      simpleId: 'book-1',
      resourceTitle: 'The Silent City',
      navPointTitle: 'Section 2',
      navUrl: ' ch.xhtml#s2 ',
    })
    expect(mark.navUrl).toBe('ch.xhtml#s2')
    expect(mark.navTitle).toBe('Section 2')
    expect(explainMarkToCitation(mark, 'book-1').navUrl).toBe('ch.xhtml#s2')
  })

  it('keeps an existing toc url when a later citation has none', () => {
    const mark = buildExplainMark({ simpleId: 'book-1', text: 'The ward collapsed.' })
    mark.navUrl = 'ch.xhtml#s2'
    mark.navTitle = 'Section 2'
    applyExplainCitation(mark, {
      id: '1',
      simpleId: 'book-1',
      resourceTitle: 'The Silent City',
    })
    expect(mark.navUrl).toBe('ch.xhtml#s2')
    expect(mark.navTitle).toBe('Section 2')
  })
})

describe('normalizeExplainPassage', () => {
  it('keeps every sentence so a short card can still make the passage clear', () => {
    expect(normalizeExplainPassage('一。二。三。四。')).toBe('一。二。三。四。')
    expect(normalizeExplainPassage('一。二。三。')).toBe('一。二。三。')
  })

  it('joins list lines into one card reply', () => {
    expect(normalizeExplainPassage('- 一。\n- 二。\n- 三。\n- 四。')).toBe('一。 二。 三。 四。')
  })
})
