/** Nearby context on each side of a selection. CJK counts as 2 bytes, ASCII as 1. */
export const UNSTUCK_NEARBY_BYTES = 1000

const UNSTUCK_MAX_SOURCE_CHARS = 1600

const NEARBY_SPACE_CODE = new Set([0x09, 0x0a, 0x0d, 0x20])
const SENTENCE_END_CHAR = new Set(['.', '。', '．', '!', '！', '?', '？'])
const CLOSING_QUOTE_CHAR = new Set(['"', "'", '\u201d', '\u2019', '」', '』'])
/** A period after these tokens is not a sentence end (`Dr. Smith`). */
const PERIOD_ABBREVIATION = new Set(['dr', 'mr', 'mrs', 'ms', 'prof', 'sr', 'jr', 'st'])

const isNearbySpace = (code: number) => NEARBY_SPACE_CODE.has(code)

const isHighSurrogate = (code: number) => code >= 0xd800 && code <= 0xdbff

const isLowSurrogate = (code: number) => code >= 0xdc00 && code <= 0xdfff

const nearbyUnitBytes = (code: number) => (code > 255 ? 2 : 1)

const isDigitChar = (char: string) => {
  if (!char) {
    return false
  }
  const code = char.charCodeAt(0)
  return (code >= 0x30 && code <= 0x39) || (code >= 0xff10 && code <= 0xff19)
}

const isLowerLetter = (char: string) => {
  if (!char) {
    return false
  }
  if (char >= 'a' && char <= 'z') {
    return true
  }
  return char.toLowerCase() === char && char.toUpperCase() !== char
}

const isAsciiLetter = (char: string) => {
  const code = char.charCodeAt(0)
  return (code >= 65 && code <= 90) || (code >= 97 && code <= 122)
}

const walkNearbyForward = (text: string, from: number, limit: number, byteBudget: number) => {
  let index = from
  let used = 0
  while (index < limit && used < byteBudget) {
    const code = text.charCodeAt(index)
    if (isNearbySpace(code)) {
      if (used + 1 > byteBudget) {
        break
      }
      let next = index + 1
      while (next < limit && isNearbySpace(text.charCodeAt(next))) {
        next += 1
      }
      used += 1
      index = next
      continue
    }
    let step = 1
    let cost = nearbyUnitBytes(code)
    if (isHighSurrogate(code) && index + 1 < limit && isLowSurrogate(text.charCodeAt(index + 1))) {
      step = 2
      cost += nearbyUnitBytes(text.charCodeAt(index + 1))
    }
    if (used + cost > byteBudget) {
      break
    }
    used += cost
    index += step
  }
  return index
}

const walkNearbyBackward = (text: string, from: number, byteBudget: number) => {
  let index = from
  let used = 0
  while (index > 0 && used < byteBudget) {
    const code = text.charCodeAt(index - 1)
    if (isNearbySpace(code)) {
      if (used + 1 > byteBudget) {
        break
      }
      let next = index - 1
      while (next > 0 && isNearbySpace(text.charCodeAt(next - 1))) {
        next -= 1
      }
      used += 1
      index = next
      continue
    }
    let step = 1
    let cost = nearbyUnitBytes(code)
    if (isLowSurrogate(code) && index >= 2 && isHighSurrogate(text.charCodeAt(index - 2))) {
      step = 2
      cost += nearbyUnitBytes(text.charCodeAt(index - 2))
    }
    if (used + cost > byteBudget) {
      break
    }
    used += cost
    index -= step
  }
  return index
}

const isAbbreviationPeriod = (text: string, index: number) => {
  let cursor = index - 1
  while (cursor >= 0 && isAsciiLetter(text[cursor])) {
    cursor -= 1
  }
  const word = text.slice(cursor + 1, index).toLowerCase()
  return word.length > 0 && PERIOD_ABBREVIATION.has(word)
}

const isPeriodBoundary = (text: string, index: number) => {
  const previous = index > 0 ? text[index - 1] : ''
  const next = index + 1 < text.length ? text[index + 1] : ''
  if (isDigitChar(previous) && isDigitChar(next)) {
    return false
  }
  let cursor = index + 1
  while (cursor < text.length && (text[cursor] === ' ' || text[cursor] === '\t')) {
    cursor += 1
  }
  if (cursor < text.length && isLowerLetter(text[cursor])) {
    return false
  }
  return !isAbbreviationPeriod(text, index)
}

const sentenceBoundaryEnd = (text: string, index: number, limit = text.length) => {
  const char = text[index]
  if (!char || index >= limit || !SENTENCE_END_CHAR.has(char)) {
    return -1
  }
  if ((char === '.' || char === '．') && !isPeriodBoundary(text, index)) {
    return -1
  }
  let end = index + 1
  while (end < limit && SENTENCE_END_CHAR.has(text[end])) {
    const next = text[end]
    if ((next === '.' || next === '．') && !isPeriodBoundary(text, end)) {
      break
    }
    end += 1
  }
  while (end < limit && CLOSING_QUOTE_CHAR.has(text[end])) {
    end += 1
  }
  return end
}

const startsAfterSentenceEnd = (text: string, index: number) => {
  if (index <= 0) {
    return true
  }
  let cursor = index - 1
  while (cursor >= 0) {
    const char = text[cursor]
    if (isNearbySpace(char.charCodeAt(0)) || CLOSING_QUOTE_CHAR.has(char)) {
      cursor -= 1
      continue
    }
    break
  }
  if (cursor < 0) {
    return true
  }
  return sentenceBoundaryEnd(text, cursor) >= 0
}

const snapNearbyBefore = (text: string, from: number, to: number) => {
  const raw = text.slice(from, to)
  if (startsAfterSentenceEnd(text, from)) {
    return raw
  }
  for (let index = from; index < to; index += 1) {
    const boundary = sentenceBoundaryEnd(text, index, to)
    if (boundary < 0) {
      continue
    }
    const snapped = text.slice(boundary, to)
    return snapped.trim() ? snapped : raw
  }
  return raw
}

const snapNearbyAfter = (text: string, from: number, to: number) => {
  let cut = -1
  for (let index = from; index < to; index += 1) {
    const boundary = sentenceBoundaryEnd(text, index, to)
    if (boundary > index) {
      cut = boundary
    }
  }
  if (cut > from) {
    return text.slice(from, cut)
  }
  return text.slice(from, to)
}

export const tidyNearby = (value: string) => value.replace(/\s+/g, ' ').trim()

const skipNearbySpaces = (text: string, from: number, limit: number) => {
  let index = from
  while (index < limit && isNearbySpace(text.charCodeAt(index))) {
    index += 1
  }
  return index
}

export const containingSentenceStart = (text: string, selectionStart: number) => {
  if (selectionStart <= 0 || startsAfterSentenceEnd(text, selectionStart)) {
    return skipNearbySpaces(text, selectionStart, text.length)
  }
  for (let index = selectionStart - 1; index >= 0; index -= 1) {
    const boundary = sentenceBoundaryEnd(text, index)
    if (boundary >= 0 && boundary <= selectionStart) {
      return skipNearbySpaces(text, boundary, text.length)
    }
  }
  return 0
}

export const containingSentenceEnd = (text: string, selectionStart: number, selectionEnd: number) => {
  for (let index = selectionStart; index < text.length; index += 1) {
    const boundary = sentenceBoundaryEnd(text, index)
    if (boundary < selectionEnd) {
      continue
    }
    return boundary
  }
  return text.length
}

const clipUnstuckPassage = (text: string): string => {
  const trimmed = text.trim()
  if (trimmed.length <= UNSTUCK_MAX_SOURCE_CHARS) {
    return trimmed
  }
  return trimmed.slice(0, UNSTUCK_MAX_SOURCE_CHARS)
}

/** The sentence that contains the selection, including the selected word. */
export const clipCurrentSentence = (
  fullText: string,
  start: number,
  end: number,
): string => {
  if (!fullText || !Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return ''
  }
  const selectionStart = Math.max(0, Math.min(start, fullText.length))
  const selectionEnd = Math.max(selectionStart, Math.min(end, fullText.length))
  const sentenceStart = containingSentenceStart(fullText, selectionStart)
  const sentenceEnd = containingSentenceEnd(fullText, selectionStart, selectionEnd)
  return clipUnstuckPassage(tidyNearby(fullText.slice(sentenceStart, Math.max(sentenceStart, sentenceEnd))))
}

export const clipNearbyText = (
  fullText: string,
  start: number,
  end: number,
  byteBudget = UNSTUCK_NEARBY_BYTES,
): string => {
  if (!fullText || !Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return ''
  }
  const selectionStart = Math.max(0, Math.min(start, fullText.length))
  const selectionEnd = Math.max(selectionStart, Math.min(end, fullText.length))
  const beforeFrom = walkNearbyBackward(fullText, selectionStart, byteBudget)
  const afterTo = walkNearbyForward(fullText, selectionEnd, fullText.length, byteBudget)
  const before = tidyNearby(snapNearbyBefore(fullText, beforeFrom, selectionStart))
  const after = tidyNearby(snapNearbyAfter(fullText, selectionEnd, afterTo))
  return [before, after].filter(Boolean).join('\n…\n')
}
