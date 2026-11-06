import type { ReflowableContentRange } from '@foxycape/core/kernal/ContentRange'
import { Language } from '@foxycape/core/kernal'
import { describe, expect, it } from 'vitest'
import {
  TranslateMarkType,
  buildTranslateMark,
  computeTranslateMarkId,
  findTranslateRecord,
  removeTranslateRecord,
  translateMarkMatchesKeyword,
  upsertTranslateRecord,
  type TranslateAnchor,
  type TranslateMark,
} from '@/services/translator'

const contentRange: ReflowableContentRange = {
  kind: 'reflowable',
  start: { tagName: 'p', tagIndex: 0, textOffset: 0 },
  end: { tagName: 'p', tagIndex: 0, textOffset: 4 },
}

const zhHans = new Language('zh-Hans', 'Chinese (Simplified)', '简体中文', 'ltr')
const japanese = new Language('ja', 'Japanese', '日本語', 'ltr')

const createAnchor = (overrides: Partial<TranslateAnchor> = {}): TranslateAnchor => ({
  markId: 'tm-1',
  simpleId: 'book-1',
  text: 'hello',
  contentRange,
  url: 'ch.xhtml',
  ...overrides,
})

describe('TranslateMark helpers', () => {
  it('builds a translate mark with empty results', () => {
    const mark = buildTranslateMark(createAnchor())
    expect(mark.type).toBe(TranslateMarkType)
    expect(mark.styleName).toBe('translate')
    expect(mark.results).toEqual([])
    expect(mark.text).toBe('hello')
  })

  it('computes a stable id for the same content', () => {
    const first = computeTranslateMarkId('book-1', 'ch.xhtml', contentRange, 'hello')
    const second = computeTranslateMarkId('book-1', 'ch.xhtml', contentRange, 'hello')
    const other = computeTranslateMarkId('book-1', 'ch.xhtml', contentRange, 'world')
    expect(first).toBe(second)
    expect(first).not.toBe(other)
  })

  it('upserts a new record and overwrites the same engine and language', () => {
    const mark = buildTranslateMark(createAnchor())
    const first = upsertTranslateRecord(mark, {
      engine: 'edgemt',
      language: zhHans,
      translatedText: '你好',
    })
    expect(mark.results).toHaveLength(1)
    expect(first.translatedText).toBe('你好')
    expect(first.language).toMatchObject({
      code: 'zh-Hans',
      title: 'Chinese (Simplified)',
      nativeTitle: '简体中文',
      dir: 'ltr',
    })

    const updated = upsertTranslateRecord(mark, {
      engine: 'edgemt',
      language: zhHans,
      translatedText: '您好',
    })
    expect(mark.results).toHaveLength(1)
    expect(updated.id).toBe(first.id)
    expect(updated.translatedText).toBe('您好')
  })

  it('appends a record when engine or language differs', () => {
    const mark = buildTranslateMark(createAnchor())
    upsertTranslateRecord(mark, {
      engine: 'edgemt',
      language: zhHans,
      translatedText: '你好',
    })
    upsertTranslateRecord(mark, {
      engine: 'ai',
      language: zhHans,
      translatedText: '嗨',
    })
    upsertTranslateRecord(mark, {
      engine: 'edgemt',
      language: japanese,
      translatedText: 'こんにちは',
    })
    expect(mark.results).toHaveLength(3)
  })

  it('removes a record by id and leaves the others', () => {
    const mark = buildTranslateMark(createAnchor())
    const first = upsertTranslateRecord(mark, {
      engine: 'edgemt',
      language: zhHans,
      translatedText: '你好',
    })
    const second = upsertTranslateRecord(mark, {
      engine: 'ai',
      language: japanese,
      translatedText: 'こんにちは',
    })
    expect(removeTranslateRecord(mark, first.id)).toBe(true)
    expect(mark.results).toHaveLength(1)
    expect(mark.results[0]?.id).toBe(second.id)
    expect(removeTranslateRecord(mark, 'missing')).toBe(false)
  })

  it('finds a stored result by engine and language code', () => {
    const mark = buildTranslateMark(createAnchor())
    upsertTranslateRecord(mark, {
      engine: 'edgemt',
      language: zhHans,
      translatedText: '你好',
    })
    expect(findTranslateRecord(mark, 'edgemt', 'zh-Hans')?.translatedText).toBe('你好')
    expect(findTranslateRecord(mark, 'ai', 'zh-Hans')).toBeUndefined()
  })

  it('matches source text or translated text', () => {
    const mark: TranslateMark = {
      ...buildTranslateMark(createAnchor({ text: 'alpha hello' })),
      results: [
        {
          id: 'r1',
          engine: 'edgemt',
          language: zhHans,
          translatedText: 'contains WORLD',
          updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
        },
      ],
    }
    expect(translateMarkMatchesKeyword(mark, 'HELLO')).toBe(true)
    expect(translateMarkMatchesKeyword(mark, 'world')).toBe(true)
    expect(translateMarkMatchesKeyword(mark, 'zzz')).toBe(false)
  })
})
