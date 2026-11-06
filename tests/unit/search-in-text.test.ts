import { describe, expect, it } from 'vitest'
import { remapOffsetsToLiveText } from '@/mediaTypes/html/search/htmlSearchRange'
import { searchInText } from '@/mediaTypes/html/search/searchInText'

const defaultOptions = {
  caseSensitive: false,
  matchDiacritics: false,
  entireWord: false,
}

describe('searchInText', () => {
  it('finds case-insensitive matches and keeps original offsets', () => {
    const hits = searchInText('Hello HELLO hello', { ...defaultOptions, query: 'hello' })
    expect(hits).toEqual([
      { start: 0, length: 5 },
      { start: 6, length: 5 },
      { start: 12, length: 5 },
    ])
  })

  it('respects caseSensitive', () => {
    const hits = searchInText('Hello hello', {
      ...defaultOptions,
      query: 'Hello',
      caseSensitive: true,
    })
    expect(hits).toEqual([{ start: 0, length: 5 }])
  })

  it('ignores diacritics when matchDiacritics is false', () => {
    const hits = searchInText('café cafe', { ...defaultOptions, query: 'cafe' })
    expect(hits).toEqual([
      { start: 0, length: 4 },
      { start: 5, length: 4 },
    ])
  })

  it('requires diacritics when matchDiacritics is true', () => {
    const hits = searchInText('café cafe', {
      ...defaultOptions,
      query: 'cafe',
      matchDiacritics: true,
    })
    expect(hits).toEqual([{ start: 5, length: 4 }])
  })

  it('maps folded combining marks back to original length', () => {
    const text = 'e\u0301clair'
    const hits = searchInText(text, { ...defaultOptions, query: 'eclair' })
    expect(hits).toEqual([{ start: 0, length: 7 }])
  })

  it('respects entireWord', () => {
    const hits = searchInText('cat catalog cat.', {
      ...defaultOptions,
      query: 'cat',
      entireWord: true,
    })
    expect(hits).toEqual([
      { start: 0, length: 3 },
      { start: 12, length: 3 },
    ])
  })

  it('stops at maxCount', () => {
    const hits = searchInText('aa aa aa', { ...defaultOptions, query: 'aa', maxCount: 2 })
    expect(hits).toHaveLength(2)
  })
})

describe('remapOffsetsToLiveText', () => {
  it('keeps offsets when the live slice already matches', () => {
    expect(remapOffsetsToLiveText('hello world', 6, 5, 'world')).toEqual({
      start: 6,
      length: 5,
    })
  })

  it('shifts to the nearest live occurrence when a prefix was injected', () => {
    expect(remapOffsetsToLiveText('XXXhello world', 0, 5, 'hello')).toEqual({
      start: 3,
      length: 5,
    })
  })
})

