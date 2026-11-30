import { describe, expect, it } from 'vitest'
import { glossaryStorageKey } from '@/fulltext-translate/glossary'
import { createReadingBackgroundQueue } from '@/fulltext-translate/readingBackground/flight'
import {
  READING_BACKGROUND_MAX_CHARS,
  READING_SYNOPSIS_MAX_CHARS,
  formatReadingBackgroundBlock,
  hasReadingMetadata,
  hasReadingSampleContent,
  hasUsableReadingBackground,
  parseReadingBackgroundJson,
} from '@/fulltext-translate/readingBackground/readingBackground'
import { parseGlossarySyncKey } from '@/cloud/SyncTableRegistry'

describe('hasReadingMetadata', () => {
  it('uses a manual or AI synopsis or background and ignores title-only metadata', () => {
    expect(hasReadingMetadata({ title: 'Book', author: 'Ann' } as never)).toBe(false)
    expect(hasReadingMetadata({ abstract: 'A story' })).toBe(true)
    expect(hasReadingMetadata({ aiMetadata: { backgroundInfo: 'The 18th century' } })).toBe(true)
    expect(hasReadingMetadata({ aiMetadata: { tags: ['history'] } })).toBe(false)
  })
})

describe('hasUsableReadingBackground', () => {
  it('ignores a failure row that has no text', () => {
    expect(hasUsableReadingBackground({ synopsis: '', background: '', errorCount: 2, simpleId: 'a', updatedAt: 1 })).toBe(false)
    expect(hasUsableReadingBackground({ synopsis: 'A story', background: '', errorCount: 0, simpleId: 'a', updatedAt: 1 })).toBe(true)
  })
})

describe('hasReadingSampleContent', () => {
  it('rejects a book that has neither text nor a contents title', () => {
    expect(hasReadingSampleContent('', [])).toBe(false)
    expect(hasReadingSampleContent('   ', ['  '])).toBe(false)
  })

  it('accepts body text or a contents title', () => {
    expect(hasReadingSampleContent('Once upon a time', [])).toBe(true)
    expect(hasReadingSampleContent('', ['Chapter 1'])).toBe(true)
  })
})

describe('parseReadingBackgroundJson', () => {
  it('reads a fenced payload and clips long fields', () => {
    const synopsis = 's'.repeat(READING_SYNOPSIS_MAX_CHARS + 20)
    const background = 'b'.repeat(READING_BACKGROUND_MAX_CHARS + 20)
    const parsed = parseReadingBackgroundJson(
      '```json\n{"synopsis":"' + synopsis + '","background":"' + background + '"}\n```',
    )
    expect(parsed?.synopsis).toHaveLength(READING_SYNOPSIS_MAX_CHARS)
    expect(parsed?.background).toHaveLength(READING_BACKGROUND_MAX_CHARS)
  })

  it('rejects an empty payload', () => {
    expect(parseReadingBackgroundJson('{"synopsis":"","background":""}')).toBeNull()
    expect(parseReadingBackgroundJson('not json')).toBeNull()
  })
})

describe('formatReadingBackgroundBlock', () => {
  it('stays empty when there is nothing to attach', () => {
    expect(formatReadingBackgroundBlock({})).toBe('')
  })

  it('includes synopsis and background as orientation', () => {
    expect(formatReadingBackgroundBlock({ abstract: 'A story', backgroundInfo: 'Qing dynasty' })).toContain('A story')
    expect(formatReadingBackgroundBlock({ abstract: 'A story', backgroundInfo: 'Qing dynasty' })).toContain('Qing dynasty')
  })
})

describe('reading background queue', () => {
  it('runs one book at a time and joins a second request for the same book', async () => {
    const queue = createReadingBackgroundQueue()
    const started: string[] = []
    let releaseFirst: () => void = () => {}
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve
    })
    queue.setRunner(async (simpleId) => {
      started.push(simpleId)
      if (simpleId === 'a') {
        await firstGate
      }
    })
    const first = queue.ensure('a')
    const joined = queue.ensure('a')
    const second = queue.ensure('b')
    await Promise.resolve()
    expect(started).toEqual(['a'])
    expect(queue.isBusy('a')).toBe(true)
    expect(queue.isBusy('b')).toBe(true)
    releaseFirst()
    await first
    await joined
    await second
    expect(started).toEqual(['a', 'b'])
    expect(queue.isBusy()).toBe(false)
  })
})

describe('glossary sync key', () => {
  it('keeps simpleId:to after the entity-table move', () => {
    expect(glossaryStorageKey('simple-a', 'zh-CN')).toBe('simple-a:zh-CN')
    expect(parseGlossarySyncKey('simple-a:zh-CN')).toEqual({ simpleId: 'simple-a', to: 'zh-CN' })
  })
})
