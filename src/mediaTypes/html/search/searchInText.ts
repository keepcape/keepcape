import type { SearchMatchOptions } from '@/services/search/types'

export interface HtmlSearchHit {
  start: number
  length: number
}

export interface HtmlSearchInTextOptions extends SearchMatchOptions {
  query: string
  maxCount?: number
}

export interface HtmlWorkerSearchRequest extends SearchMatchOptions {
  text: string
  query: string
  searchedCount: number
  maxSearchCount: number
}

const WORD_CHAR = /\p{L}|\p{N}/u
const COMBINING_MARKS = /\p{M}/gu

const foldChar = (ch: string, options: SearchMatchOptions): string => {
  let next = options.caseSensitive ? ch : ch.toLocaleLowerCase()
  if (!options.matchDiacritics) {
    next = next.normalize('NFD').replace(COMBINING_MARKS, '')
  }
  return next
}

const foldText = (text: string, options: SearchMatchOptions) => {
  let folded = ''
  const map: number[] = []
  for (let i = 0; i < text.length; i++) {
    const piece = foldChar(text[i], options)
    for (let j = 0; j < piece.length; j++) {
      folded += piece[j]
      map.push(i)
    }
  }
  return { folded, map }
}

const isWordBoundary = (text: string, start: number, length: number) => {
  const before = start <= 0 || !WORD_CHAR.test(text[start - 1] ?? '')
  const after = start + length >= text.length || !WORD_CHAR.test(text[start + length] ?? '')
  return before && after
}

export const searchInText = (text: string, options: HtmlSearchInTextOptions): HtmlSearchHit[] => {
  const query = options.query
  if (!text || !query) {
    return []
  }
  const maxCount = options.maxCount ?? Number.POSITIVE_INFINITY
  if (maxCount <= 0) {
    return []
  }
  const { folded, map } = foldText(text, options)
  const foldedQuery = foldText(query, options).folded
  if (!foldedQuery) {
    return []
  }

  const hits: HtmlSearchHit[] = []
  let from = 0
  while (from <= folded.length - foldedQuery.length) {
    const index = folded.indexOf(foldedQuery, from)
    if (index < 0) {
      break
    }
    const start = map[index] ?? 0
    const endIndex = index + foldedQuery.length
    const end = endIndex < map.length ? (map[endIndex] ?? text.length) : text.length
    const length = Math.max(1, end - start)
    if (!options.entireWord || isWordBoundary(text, start, length)) {
      hits.push({ start, length })
      if (hits.length >= maxCount) {
        break
      }
    }
    from = index + 1
  }
  return hits
}
