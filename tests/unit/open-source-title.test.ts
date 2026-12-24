import { describe, expect, it } from 'vitest'
import { isLikelyFileNameTitle } from '@/reader/openSource'

describe('isLikelyFileNameTitle', () => {
  it('treats catalog file names as titles to replace', () => {
    expect(isLikelyFileNameTitle('Story.epub')).toBe(true)
    expect(isLikelyFileNameTitle('Paper.PDF')).toBe(true)
    expect(isLikelyFileNameTitle('Notes.xhtml')).toBe(true)
    expect(isLikelyFileNameTitle('The Old Man and the Sea')).toBe(false)
  })
})
