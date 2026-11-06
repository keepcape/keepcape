import { getByteLength } from '@foxycape/core/kernal/common/text'

const DEFAULT_CONTEXT_CHARS = 20
const LATIN_CONTEXT_MULTIPLIER = 2
const WORD_BOUNDARY = /[\s\u3000]/

const isAsciiText = (value: string) =>
  value.length > 0 && getByteLength(value) === value.length

const resolveContextChars = (sample: string, contextChars: number) =>
  isAsciiText(sample) ? contextChars * LATIN_CONTEXT_MULTIPLIER : contextChars

const dropBrokenLeadingWord = (value: string) => {
  const index = value.search(WORD_BOUNDARY)
  return index >= 0 ? value.slice(index + 1) : value
}

const dropBrokenTrailingWord = (value: string) => {
  const index = value.search(/[\s\u3000][^\s\u3000]*$/)
  return index >= 0 ? value.slice(0, index) : value
}

export const buildShowTextSnippet = (
  text: string,
  start: number,
  length: number,
  keywordColor = 'var(--primary)',
  contextChars = DEFAULT_CONTEXT_CHARS,
): string => {
  const safeStart = Math.max(0, Math.min(start, text.length))
  const safeEnd = Math.max(safeStart, Math.min(start + length, text.length))
  const sample = text.slice(
    Math.max(0, safeStart - contextChars),
    Math.min(text.length, safeEnd + contextChars),
  )
  const resolvedContext = resolveContextChars(sample, contextChars)
  const beforeStart = Math.max(0, safeStart - resolvedContext)
  const afterEnd = Math.min(text.length, safeEnd + resolvedContext)
  let before = text.slice(beforeStart, safeStart)
  let after = text.slice(safeEnd, afterEnd)
  if (isAsciiText(sample)) {
    if (beforeStart > 0) {
      before = dropBrokenLeadingWord(before)
    }
    if (afterEnd < text.length) {
      after = dropBrokenTrailingWord(after)
    }
  }
  const match = text.slice(safeStart, safeEnd)
  const escape = (value: string) =>
    value
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\s+/g, ' ')
  return `${escape(before)}<span style="color:${keywordColor}">${escape(match)}</span>${escape(after)}`
}
