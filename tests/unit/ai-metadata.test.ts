import { describe, expect, it } from 'vitest'
import {
  isUsableAiModel,
  resolveAiModelAvailability,
} from '@/ai/llm/usableAiModel'
import {
  AI_METADATA_NO_TOC_MID,
  AI_METADATA_NO_TOC_PREFIX,
  AI_METADATA_NO_TOC_SUFFIX,
  AI_METADATA_SUMMARY_PREFIX,
  AI_METADATA_SUMMARY_SUFFIX,
  AI_METADATA_USEFUL_TOC_MIN_COUNT,
  AI_METADATA_WITH_TOC_PREFIX,
  AI_METADATA_WITH_TOC_SUFFIX,
  buildAiMetadataDocumentSection,
  flattenNavOutlineTitles,
  isUsefulAiMetadataToc,
  sampleBookTextForMetadata,
} from '@/ai/summary/bookTextSample'
import {
  AI_METADATA_MAX_ERRORS,
  classifyAiMetadataFailure,
  hasUsefulAiMetadata,
  parseAiMetadataJson,
  resolveAiMetadataFailNotice,
  resolveAiMetadataStatusKind,
  shouldAutoEnrichAiMetadata,
  shouldShowAiMetadataFailure,
} from '@/bookshelf/aiMetadata/aiMetadata'

describe('hasUsefulAiMetadata', () => {
  it('ignores title-only metadata from file-like fields', () => {
    expect(hasUsefulAiMetadata({ title: 'Book', author: 'Ann' })).toBe(false)
  })

  it('accepts synopsis, tags, or related books', () => {
    expect(hasUsefulAiMetadata({ abstract: 'A short synopsis' })).toBe(true)
    expect(hasUsefulAiMetadata({ tags: ['history'] })).toBe(true)
    expect(hasUsefulAiMetadata({ recommendedBooks: [{ title: 'Other', author: '', introduction: '' }] })).toBe(true)
  })
})

describe('shouldAutoEnrichAiMetadata', () => {
  const ready = {
    autoEnrich: true,
    hasUsefulAiMetadata: false,
    stopped: false,
    errorCount: 0,
    hasModel: true,
  }

  it('starts only when the toggle is on, there is no useful AI data, and a model is ready', () => {
    expect(shouldAutoEnrichAiMetadata(ready)).toBe(true)
    expect(shouldAutoEnrichAiMetadata({ ...ready, autoEnrich: false })).toBe(false)
    expect(shouldAutoEnrichAiMetadata({ ...ready, hasUsefulAiMetadata: true })).toBe(false)
    expect(shouldAutoEnrichAiMetadata({ ...ready, hasModel: false })).toBe(false)
  })

  it('does not restart a book the user stopped or that failed too many times', () => {
    expect(shouldAutoEnrichAiMetadata({ ...ready, stopped: true })).toBe(false)
    expect(shouldAutoEnrichAiMetadata({ ...ready, errorCount: AI_METADATA_MAX_ERRORS })).toBe(false)
    expect(shouldAutoEnrichAiMetadata({ ...ready, errorCount: AI_METADATA_MAX_ERRORS - 1 })).toBe(true)
  })

  it('lets an explicit retry ignore the error limit', () => {
    expect(
      shouldAutoEnrichAiMetadata({
        ...ready,
        errorCount: AI_METADATA_MAX_ERRORS + 2,
        ignoreErrorLimit: true,
      }),
    ).toBe(true)
  })
})

describe('resolveAiMetadataStatusKind', () => {
  const idle = {
    isEnriching: false,
    hasUsefulAiMetadata: false,
    jobFailed: false,
    needsModel: false,
    errorCount: 0,
  }

  it('shows a spinner, red retry, or green retry', () => {
    expect(resolveAiMetadataStatusKind({ ...idle, isEnriching: true })).toBe('running')
    expect(resolveAiMetadataStatusKind({ ...idle, jobFailed: true })).toBe('failed')
    expect(resolveAiMetadataStatusKind({ ...idle, needsModel: true })).toBe('failed')
    expect(resolveAiMetadataStatusKind({ ...idle, errorCount: AI_METADATA_MAX_ERRORS })).toBe('failed')
    expect(resolveAiMetadataStatusKind({ ...idle, hasUsefulAiMetadata: true })).toBe('success')
    expect(resolveAiMetadataStatusKind({ ...idle, hasUsefulAiMetadata: true, jobFailed: true })).toBe('failed')
    expect(resolveAiMetadataStatusKind(idle)).toBe('hidden')
  })
})

describe('shouldShowAiMetadataFailure', () => {
  const hidden = {
    autoEnrich: true,
    hasUsefulAiMetadata: false,
    isEnriching: false,
    jobFailed: false,
    errorCount: 0,
  }

  it('shows retry after a failed extract or when the error limit is reached', () => {
    expect(shouldShowAiMetadataFailure({ ...hidden, jobFailed: true })).toBe(true)
    expect(shouldShowAiMetadataFailure({ ...hidden, errorCount: AI_METADATA_MAX_ERRORS })).toBe(true)
    expect(shouldShowAiMetadataFailure(hidden)).toBe(false)
    expect(shouldShowAiMetadataFailure({ ...hidden, jobFailed: true, isEnriching: true })).toBe(false)
    expect(shouldShowAiMetadataFailure({ ...hidden, jobFailed: true, autoEnrich: false })).toBe(false)
  })
})

describe('isUsableAiModel', () => {
  it('requires a custom model or a signed-in official account with tokens', () => {
    expect(isUsableAiModel({ hasCustomModel: false, isLoggedIn: false, tokenCount: 0 })).toBe(false)
    expect(isUsableAiModel({ hasCustomModel: false, isLoggedIn: true, tokenCount: 0 })).toBe(false)
    expect(isUsableAiModel({ hasCustomModel: false, isLoggedIn: true, tokenCount: 10 })).toBe(true)
    expect(isUsableAiModel({ hasCustomModel: true, isLoggedIn: false, tokenCount: 0 })).toBe(true)
  })
})

describe('resolveAiModelAvailability', () => {
  it('distinguishes login, token, and generic model gaps', () => {
    expect(resolveAiModelAvailability({ hasCustomModel: true, isLoggedIn: false, tokenCount: 0 })).toEqual({
      ok: true,
    })
    expect(resolveAiModelAvailability({ hasCustomModel: false, isLoggedIn: false, tokenCount: 0 })).toEqual({
      ok: false,
      reason: 'need-login',
    })
    expect(resolveAiModelAvailability({ hasCustomModel: false, isLoggedIn: true, tokenCount: 0 })).toEqual({
      ok: false,
      reason: 'no-token',
    })
  })
})

describe('classifyAiMetadataFailure', () => {
  it('maps login, token, model, and network errors', () => {
    expect(classifyAiMetadataFailure({ isNotLogin: true })).toBe('need-login')
    expect(classifyAiMetadataFailure({ code: 'no-ai-token' })).toBe('no-token')
    expect(classifyAiMetadataFailure({ code: '420' })).toBe('no-token')
    expect(classifyAiMetadataFailure({ code: 420 as unknown as string })).toBe('no-token')
    expect(classifyAiMetadataFailure({ message: 'AI tokens have been used up', code: 'no-ai-provider' })).toBe('no-token')
    expect(classifyAiMetadataFailure({ code: 'no-ai-provider' })).toBe('no-model')
    expect(classifyAiMetadataFailure({ message: 'Failed to fetch' })).toBe('network')
    expect(classifyAiMetadataFailure({ isNetwork: true })).toBe('network')
    expect(classifyAiMetadataFailure({ message: 'boom' })).toBe('failed')
  })
})

describe('resolveAiMetadataFailNotice', () => {
  it('uses specific copy, then a raw message, then the generic fallback', () => {
    expect(resolveAiMetadataFailNotice({ kind: 'need-login' }).key).toBe('bookshelf.enrichNeedsLogin')
    expect(resolveAiMetadataFailNotice({ kind: 'no-token' }).key).toBe('share_insufficient_ai_tokens')
    expect(resolveAiMetadataFailNotice({ kind: 'no-model' }).key).toBe('bookshelf.enrichNeedsModel')
    expect(resolveAiMetadataFailNotice({ kind: 'network' }).key).toBe('bookshelf.enrichNetworkError')
    expect(resolveAiMetadataFailNotice({ kind: 'empty' }).key).toBe('bookshelf.enrichNoText')
    expect(resolveAiMetadataFailNotice({ kind: 'failed', message: 'Rate limited' })).toEqual({
      key: '',
      fallback: 'Rate limited',
    })
    expect(resolveAiMetadataFailNotice({ kind: 'failed' }).key).toBe('bookshelf.enrichFailed')
  })
})

describe('parseAiMetadataJson', () => {
  it('reads a bare JSON object and recommended books', () => {
    const metadata = parseAiMetadataJson(
      JSON.stringify({
        title: '  Dune  ',
        abstract: 'Desert planet',
        tags: ['sf', ' ', 1],
        recommendedBooks: [{ title: 'Foundation', author: 'Asimov', introduction: 'Empire' }, { title: '' }],
      }),
    )
    expect(metadata).toMatchObject({
      title: 'Dune',
      abstract: 'Desert planet',
      tags: ['sf'],
    })
    expect(metadata?.recommendedBooks).toEqual([{ title: 'Foundation', author: 'Asimov', introduction: 'Empire' }])
  })

  it('unwraps fenced JSON and rejects empty payloads', () => {
    expect(parseAiMetadataJson('```json\n{"authorInfo":"Born in 1920"}\n```')?.authorInfo).toBe('Born in 1920')
    expect(parseAiMetadataJson('not json')).toBeNull()
    expect(parseAiMetadataJson('{"title":"Only title"}')).toMatchObject({ title: 'Only title' })
  })
})

describe('isUsefulAiMetadataToc', () => {
  it('requires more than 10 titled entries', () => {
    const titles = Array.from({ length: AI_METADATA_USEFUL_TOC_MIN_COUNT }, (_, index) => `Ch ${index + 1}`)
    expect(isUsefulAiMetadataToc(titles)).toBe(false)
    expect(isUsefulAiMetadataToc([...titles, 'Ch 11'])).toBe(true)
    expect(isUsefulAiMetadataToc([...titles, '   '])).toBe(false)
  })
})

describe('flattenNavOutlineTitles', () => {
  it('keeps nested titles and skips blanks', () => {
    expect(
      flattenNavOutlineTitles([
        { title: 'Cover', children: [] },
        {
          title: 'Part 1',
          children: [{ title: '  Chapter A  ' }, { title: '   ' }, { title: 'Chapter B' }],
        },
      ]),
    ).toEqual(['Cover', 'Part 1', '  Chapter A', '  Chapter B'])
  })
})

describe('sampleBookTextForMetadata', () => {
  it('keeps short text in every mode', () => {
    expect(sampleBookTextForMetadata('  hello  ', 'with-toc')).toEqual({
      text: 'hello',
      clipped: false,
      mode: 'with-toc',
    })
    expect(sampleBookTextForMetadata('hello', 'no-toc').clipped).toBe(false)
    expect(sampleBookTextForMetadata('hello', 'summaries').clipped).toBe(false)
  })

  it('uses compact head and tail when a useful TOC exists', () => {
    const long = `${'a'.repeat(AI_METADATA_WITH_TOC_PREFIX)}${'b'.repeat(8_000)}${'c'.repeat(AI_METADATA_WITH_TOC_SUFFIX)}`
    const sampled = sampleBookTextForMetadata(long, 'with-toc')
    expect(sampled.clipped).toBe(true)
    expect(sampled.text.startsWith('a'.repeat(AI_METADATA_WITH_TOC_PREFIX))).toBe(true)
    expect(sampled.text.endsWith('c'.repeat(AI_METADATA_WITH_TOC_SUFFIX))).toBe(true)
    expect(sampled.text.includes('b')).toBe(false)
  })

  it('samples beginning, two middle windows, and ending without a useful TOC', () => {
    const prefix = 'a'.repeat(AI_METADATA_NO_TOC_PREFIX)
    const firstHalf = 'b'.repeat(30_000)
    const secondHalf = 'c'.repeat(30_000)
    const suffix = 'd'.repeat(AI_METADATA_NO_TOC_SUFFIX)
    const sampled = sampleBookTextForMetadata(`${prefix}${firstHalf}${secondHalf}${suffix}`, 'no-toc')
    expect(sampled.clipped).toBe(true)
    expect(sampled.text.startsWith(`--- beginning ---\n${prefix}`)).toBe(true)
    expect(sampled.text).toContain(`--- around 1/3 ---\n${'b'.repeat(AI_METADATA_NO_TOC_MID)}`)
    expect(sampled.text).toContain(`--- around 2/3 ---\n${'c'.repeat(AI_METADATA_NO_TOC_MID)}`)
    expect(sampled.text.endsWith(`--- ending ---\n${suffix}`)).toBe(true)
  })

  it('clips long chapter summaries at both ends', () => {
    const long = `${'a'.repeat(AI_METADATA_SUMMARY_PREFIX)}${'b'.repeat(5_000)}${'c'.repeat(AI_METADATA_SUMMARY_SUFFIX)}`
    const sampled = sampleBookTextForMetadata(long, 'summaries')
    expect(sampled.clipped).toBe(true)
    expect(sampled.text.startsWith('a'.repeat(AI_METADATA_SUMMARY_PREFIX))).toBe(true)
    expect(sampled.text.endsWith('c'.repeat(AI_METADATA_SUMMARY_SUFFIX))).toBe(true)
  })
})

describe('buildAiMetadataDocumentSection', () => {
  it('prepends the outline and uses compact samples when the TOC is useful', () => {
    const tocTitles = Array.from({ length: 11 }, (_, index) => `Ch ${index + 1}`)
    const text = `${'a'.repeat(AI_METADATA_WITH_TOC_PREFIX)}${'b'.repeat(8_000)}${'c'.repeat(AI_METADATA_WITH_TOC_SUFFIX)}`
    const section = buildAiMetadataDocumentSection({
      text,
      fromSummaries: false,
      partCount: 0,
      tocTitles,
    })
    expect(section.startsWith('**Table of contents (11 items):**')).toBe(true)
    expect(section).toContain('Ch 1')
    expect(section).toContain(`first ${AI_METADATA_WITH_TOC_PREFIX} and last ${AI_METADATA_WITH_TOC_SUFFIX}`)
    expect(section).not.toContain('middle windows')
  })

  it('falls back to head-middle-tail sampling when the TOC has 10 or fewer items', () => {
    const tocTitles = Array.from({ length: 10 }, (_, index) => `Ch ${index + 1}`)
    const text = `${'a'.repeat(AI_METADATA_NO_TOC_PREFIX)}${'b'.repeat(AI_METADATA_NO_TOC_MID)}${'x'.repeat(4_000)}${'c'.repeat(AI_METADATA_NO_TOC_MID)}${'d'.repeat(AI_METADATA_NO_TOC_SUFFIX)}`
    const section = buildAiMetadataDocumentSection({
      text,
      fromSummaries: false,
      partCount: 0,
      tocTitles,
    })
    expect(section).toContain('**Table of contents (10 items):**')
    expect(section).toContain('two 10000-character middle windows')
  })
})
