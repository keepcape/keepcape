import { describe, expect, it } from 'vitest'
import type { Mark } from '@/services/mark/Mark'
import { markMatchesFilters } from '@/components/reader-chrome/panels/markListFilter'

const mark = (type: Mark['type'], styleName: Mark['styleName'] = 'mark_pen'): Mark => ({
  markId: `${type}-1`,
  simpleId: 'book',
  type,
  text: 'quote',
  styleName,
  contentRange: {
    kind: 'reflowable',
    start: { tagName: 'P', tagIndex: 0, textOffset: 0 },
    end: { tagName: 'P', tagIndex: 0, textOffset: 4 },
  },
  createdAt: 1,
  updatedAt: 1,
})

describe('markListFilter', () => {
  it('keeps bookmark and favorite marks in the unfiltered highlight list', () => {
    expect(markMatchesFilters(mark('bookmark'), [], [])).toBe(true)
    expect(markMatchesFilters(mark('favorite'), [], [])).toBe(true)
    expect(markMatchesFilters(mark('drawline'), [], [])).toBe(true)
  })

  it('does not mix bookmark and favorite when a type filter is on', () => {
    expect(markMatchesFilters(mark('favorite'), ['bookmark'], [])).toBe(false)
    expect(markMatchesFilters(mark('bookmark'), ['favorite'], [])).toBe(false)
    expect(markMatchesFilters(mark('favorite'), ['favorite'], [])).toBe(true)
    expect(markMatchesFilters(mark('drawline'), ['favorite'], [])).toBe(false)
  })
})
