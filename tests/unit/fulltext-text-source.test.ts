import { describe, expect, it } from 'vitest'
import {
  canChooseFulltextTranslationText,
  getFulltextIgnoreTags,
  getFulltextTextScope,
  resolveFulltextTextSource,
} from '@/fulltext-translate/compat/types'
import {
  charOffsetsToRangeForScope,
  charOffsetsToRangeIgnoringTags,
  charOffsetsToRangesForScope,
  getTextForScope,
  getTextIgnoringTags,
  getTextOffsetIgnoringTags,
} from '@/mediaTypes/html/fulltext/ignoreTags'
import { charOffsetsToRange } from '@/mediaTypes/html/search/htmlSearchRange'

describe('resolveFulltextTextSource', () => {
  it('uses original when translation is off', () => {
    expect(resolveFulltextTextSource(false, 'internal-comparison', true)).toBe('original')
    expect(resolveFulltextTextSource(false, 'only-translation', true)).toBe('original')
  })

  it('uses translation in translation-only mode', () => {
    expect(resolveFulltextTextSource(true, 'only-translation', false)).toBe('translation')
    expect(resolveFulltextTextSource(true, 'only-translation', true)).toBe('translation')
  })

  it('follows the preference in side-by-side mode', () => {
    expect(resolveFulltextTextSource(true, 'internal-comparison', false)).toBe('original')
    expect(resolveFulltextTextSource(true, 'internal-comparison', true)).toBe('translation')
  })
})

describe('getFulltextTextScope', () => {
  it('ignores mt when reading original', () => {
    expect(getFulltextTextScope(false, 'internal-comparison', false)).toEqual({ ignoreTags: ['mt'] })
    expect(getFulltextTextScope(true, 'internal-comparison', false)).toEqual({ ignoreTags: ['mt'] })
    expect(getFulltextIgnoreTags(true, 'internal-comparison', false)).toEqual(['mt'])
  })

  it('includes only mt when reading translation', () => {
    expect(getFulltextTextScope(true, 'only-translation', false)).toEqual({ includeTags: ['mt'] })
    expect(getFulltextTextScope(true, 'internal-comparison', true)).toEqual({ includeTags: ['mt'] })
    expect(getFulltextIgnoreTags(true, 'only-translation', false)).toEqual([])
  })
})

describe('canChooseFulltextTranslationText', () => {
  it('is only available in enabled side-by-side mode', () => {
    expect(canChooseFulltextTranslationText(false, 'internal-comparison')).toBe(false)
    expect(canChooseFulltextTranslationText(true, 'only-translation')).toBe(false)
    expect(canChooseFulltextTranslationText(true, 'internal-comparison')).toBe(true)
  })
})

describe('getTextIgnoringTags / getTextOffsetIgnoringTags', () => {
  const mount = () => {
    const root = document.createElement('p')
    root.innerHTML = '<st>原文句子</st><mt>Translated sentence</mt>'
    document.body.appendChild(root)
    return root
  }

  it('extracts original or translation text by ignored tags', () => {
    const root = mount()
    expect(getTextIgnoringTags(root, ['mt'])).toBe('原文句子')
    expect(getTextIgnoringTags(root, ['st'])).toBe('Translated sentence')
    root.remove()
  })

  it('maps a caret in original text without counting translation', () => {
    const root = mount()
    const original = root.querySelector('st')?.firstChild as Text
    expect(getTextOffsetIgnoringTags(root, original, 2, ['mt'])).toBe(2)
    expect(getTextOffsetIgnoringTags(root, original, 2, ['st'])).toBe(0)
    root.remove()
  })

  it('maps a caret in translation text without counting original', () => {
    const root = mount()
    const translated = root.querySelector('mt')?.firstChild as Text
    expect(getTextOffsetIgnoringTags(root, translated, 4, ['st'])).toBe(4)
    expect(getTextOffsetIgnoringTags(root, translated, 4, ['mt'])).toBe('原文句子'.length)
    root.remove()
  })

  it('maps translation search offsets into mt instead of st', () => {
    const root = mount()
    const text = getTextIgnoringTags(root, ['st'])
    const start = text.indexOf('Translated')
    const ignoreSt = charOffsetsToRangeIgnoringTags(root, start, 'Translated'.length, ['st'])
    const naive = charOffsetsToRange(root, start, 'Translated'.length)
    expect(ignoreSt?.startContainer.parentElement?.tagName.toLowerCase()).toBe('mt')
    expect(ignoreSt?.toString()).toBe('Translated')
    expect(naive?.startContainer.parentElement?.tagName.toLowerCase()).toBe('st')
    root.remove()
  })
})

describe('fulltext text scope isolation', () => {
  const mountComparison = () => {
    const root = document.createElement('div')
    root.innerHTML = [
      '<p><st>最佳旅游时间</st><mt>Best time to visit</mt></p>',
      '<p>未包裹原文 <st>第二句</st><mt>Second sentence</mt></p>',
    ].join('')
    document.body.appendChild(root)
    return root
  }

  it('include mt does not contain original words', () => {
    const root = mountComparison()
    const text = getTextForScope(root, { includeTags: ['mt'] })
    expect(text).toBe('Best time to visitSecond sentence')
    expect(text.includes('最佳')).toBe(false)
    expect(text.includes('未包裹原文')).toBe(false)
    expect(text.indexOf('最佳')).toBe(-1)
    root.remove()
  })

  it('does not map original words onto translation ranges', () => {
    const root = mountComparison()
    const text = getTextForScope(root, { includeTags: ['mt'] })
    expect(text.indexOf('最佳旅游时间')).toBe(-1)
    const range = charOffsetsToRangeForScope(root, 0, 4, { includeTags: ['mt'] })
    expect(range?.toString()).toBe('Best')
    expect(range?.startContainer.parentElement?.tagName.toLowerCase()).toBe('mt')
    root.remove()
  })

  it('splits original ranges so they do not include translation', () => {
    const root = mountComparison()
    const original = getTextForScope(root, { ignoreTags: ['mt'] })
    const ranges = charOffsetsToRangesForScope(root, 0, original.length, { ignoreTags: ['mt'] })
    expect(ranges.length).toBeGreaterThan(1)
    for (const range of ranges) {
      expect(range.toString().includes('Best')).toBe(false)
      expect(range.toString().includes('Second')).toBe(false)
    }
    expect(ranges.map((range) => range.toString()).join('')).toBe(original)
    root.remove()
  })

  it('splits translation ranges so they do not include original', () => {
    const root = mountComparison()
    const translation = getTextForScope(root, { includeTags: ['mt'] })
    const ranges = charOffsetsToRangesForScope(root, 0, translation.length, { includeTags: ['mt'] })
    expect(ranges.length).toBe(2)
    expect(ranges[0]?.toString()).toBe('Best time to visit')
    expect(ranges[1]?.toString()).toBe('Second sentence')
    for (const range of ranges) {
      expect(range.toString().includes('最佳')).toBe(false)
      expect(range.toString().includes('未包裹')).toBe(false)
    }
    root.remove()
  })
})
