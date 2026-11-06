import { describe, expect, it } from 'vitest'
import { formatNavChapterLabel } from '@/components/reader-chrome/formatNavChapterLabel'

const t = (_key: string, fallback: string, named?: Record<string, string | number>) =>
  named
    ? Object.entries(named).reduce((text, [name, value]) => text.replace(`{${name}}`, String(value)), fallback)
    : fallback

describe('formatNavChapterLabel', () => {
  it('formats flattened navpoint progress as chapter N / M', () => {
    expect(formatNavChapterLabel({ type: 'navpoint', current: 15, total: 25 }, t)).toBe('Ch. 16 / 25')
  })

  it('skips file progress and incomplete nav', () => {
    expect(formatNavChapterLabel({ type: 'file', current: 2, total: 12 }, t)).toBe('')
    expect(formatNavChapterLabel({ type: 'navpoint', current: 0, total: 1 }, t)).toBe('')
    expect(formatNavChapterLabel({ type: 'navpoint', current: -1, total: 18 }, t)).toBe('')
    expect(formatNavChapterLabel(null, t)).toBe('')
  })
})
