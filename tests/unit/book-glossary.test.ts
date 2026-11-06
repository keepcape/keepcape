import { describe, expect, it } from 'vitest'
import { serializeTranslateOptionsForCacheKey, TranslateOptions } from '@/services/translator'
import {
  applyLockedGlossary,
  collectGlossarySample,
  createEmptyGlossary,
  formatGlossaryPromptBlock,
  GLOSSARY_EXTRACT_CHAR_LIMIT,
  lockGlossaryEntry,
  mergeExtractedEntries,
  parseExtractedGlossaryEntries,
  renameGlossaryEntry,
  replaceGlossaryToken,
} from '@/fulltext-translate/glossary'

describe('collectGlossarySample', () => {
  it('takes the opening spines and stops at the char budget', () => {
    const sample = collectGlossarySample([
      { text: 'Chapter 1\nHarry Potter left the cupboard.' },
      { text: 'Hogwarts accepted him that fall.' },
      { text: 'x'.repeat(GLOSSARY_EXTRACT_CHAR_LIMIT) },
    ])
    expect(sample).toContain('Harry Potter')
    expect(sample).toContain('Hogwarts')
    expect(sample.length).toBeLessThanOrEqual(GLOSSARY_EXTRACT_CHAR_LIMIT)
  })
})

describe('locked glossary replacements', () => {
  it('replaces leftover source names and previous targets', () => {
    const glossary = createEmptyGlossary('book-1', 'zh-cn')
    glossary.entries = [
      {
        id: 'e1',
        source: 'Harry Potter',
        target: '哈里·波特',
        previousTarget: '哈利·波特',
        aliases: ['哈利·波特'],
        locked: true,
        kind: 'person',
      },
    ]
    expect(applyLockedGlossary('Harry Potter met 哈利·波特 at school.', glossary)).toBe(
      '哈里·波特 met 哈里·波特 at school.',
    )
  })

  it('does not rewrite unlocked suggestions', () => {
    const glossary = createEmptyGlossary('book-1', 'zh-cn')
    glossary.entries = [
      { id: 'e1', source: 'Hogwarts', target: '霍格沃茨', locked: false, kind: 'place' },
    ]
    expect(applyLockedGlossary('Hogwarts is a school.', glossary)).toBe('Hogwarts is a school.')
  })

  it('uses latin token boundaries', () => {
    expect(replaceGlossaryToken('Harrington saw Harry.', 'Harry', '哈里')).toBe(
      'Harrington saw 哈里.',
    )
  })
})

describe('lock and rename', () => {
  it('locks a suggested name and keeps later renames as aliases', () => {
    const base = createEmptyGlossary('book-1', 'zh-cn')
    const merged = mergeExtractedEntries(base, [
      { source: 'Hermione', target: '赫敏', kind: 'person' },
    ])
    const locked = lockGlossaryEntry(merged, merged.entries[0].id)
    expect(locked.entries[0].locked).toBe(true)
    const renamed = renameGlossaryEntry(locked, locked.entries[0].id, '赫敏·格兰杰')
    expect(renamed.entries[0].target).toBe('赫敏·格兰杰')
    expect(renamed.entries[0].previousTarget).toBe('赫敏')
    expect(renamed.entries[0].aliases).toContain('赫敏')
    expect(applyLockedGlossary('赫敏 opened the book.', renamed)).toBe('赫敏·格兰杰 opened the book.')
  })
})

describe('glossary prompt and cache key', () => {
  it('formats locked names as a hard constraint block', () => {
    const glossary = createEmptyGlossary('book-1', 'zh-cn')
    glossary.entries = [
      { id: 'e1', source: 'Dumbledore', target: '邓布利多', locked: true, kind: 'person' },
    ]
    const block = formatGlossaryPromptBlock(glossary)
    expect(block).toContain('MUST use these exact target names')
    expect(block).toContain('Dumbledore → 邓布利多')
  })

  it('excludes translationGlossary from the chapter cache key', () => {
    const options = new TranslateOptions()
    options.type = 'ai'
    options.quality = 'medium'
    const withGlossary = new TranslateOptions()
    withGlossary.type = 'ai'
    withGlossary.quality = 'medium'
    withGlossary.translationGlossary = 'Harry → 哈利'
    expect(serializeTranslateOptionsForCacheKey(withGlossary)).toBe(
      serializeTranslateOptionsForCacheKey(options),
    )
    expect(serializeTranslateOptionsForCacheKey(withGlossary)).not.toContain('哈利')
  })
})

describe('parseExtractedGlossaryEntries', () => {
  it('reads a JSON glossary payload', () => {
    const entries = parseExtractedGlossaryEntries(
      '{"entries":[{"source":"Ron","target":"罗恩","kind":"person"},{"source":"","target":"x"}]}',
    )
    expect(entries).toEqual([{ source: 'Ron', target: '罗恩', kind: 'person' }])
  })
})
