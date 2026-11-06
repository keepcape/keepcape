import { getByteLength } from '@foxycape/core/kernal/common/text'
import { splitToSentences, type TextSegment } from '@foxycape/core/kernal/services/text/splitter'

const CJK_IDEOGRAPH_REGEX = /[\u2E00-\u312F\u3190-\u9FFF]/
const isLayoutWhitespace = (char: string) =>
  char === ' ' || char === '\n' || char === '\r' || char === '\t'

export interface NormalizedTextMapping {
  normalized: string
  normToRaw: Array<{ rawStart: number; rawEnd: number }>
}

export const buildNormalizedToRawMapping = (rawText: string): NormalizedTextMapping => {
  const normToRaw: Array<{ rawStart: number; rawEnd: number }> = []
  const normalizedChars: string[] = []
  let i = 0
  while (i < rawText.length) {
    const char = rawText[i]
    if (isLayoutWhitespace(char)) {
      const prevChar = normalizedChars.length > 0 ? normalizedChars[normalizedChars.length - 1] : ''
      let j = i + 1
      while (j < rawText.length && isLayoutWhitespace(rawText[j])) {
        j += 1
      }
      const nextChar = j < rawText.length ? rawText[j] : ''
      const prevIsCjk = prevChar !== '' && CJK_IDEOGRAPH_REGEX.test(prevChar)
      const nextIsCjk = nextChar !== '' && CJK_IDEOGRAPH_REGEX.test(nextChar)
      if (prevIsCjk && nextIsCjk) {
        i = j
        continue
      }
      normalizedChars.push(' ')
      normToRaw.push({ rawStart: i, rawEnd: j })
      i = j
      continue
    }
    normalizedChars.push(char)
    normToRaw.push({ rawStart: i, rawEnd: i + 1 })
    i += 1
  }
  return {
    normalized: normalizedChars.join(''),
    normToRaw,
  }
}

export interface ChunkWithText {
  text: string
  offset?: number
  duration?: number
}

export const findChunkInRawText = (
  rawText: string,
  chunks: ChunkWithText[],
  currentTime: number,
): { rawStart: number; rawEnd: number } | null => {
  if (!rawText || !chunks?.length || currentTime == null) {
    return null
  }
  const { normalized, normToRaw } = buildNormalizedToRawMapping(rawText)
  const currentTimeUnits = currentTime * 1e7
  let searchStartNorm = 0
  for (const chunk of chunks) {
    const chunkText = chunk.text ?? ''
    if (!chunkText) {
      continue
    }
    const idx = normalized.indexOf(chunkText, searchStartNorm)
    if (idx < 0) {
      continue
    }
    const endOffset = (chunk.offset ?? 0) + (chunk.duration ?? 0)
    if (currentTimeUnits >= (chunk.offset ?? 0) && currentTimeUnits < endOffset) {
      const len = chunkText.length
      if (idx + len > normToRaw.length) {
        continue
      }
      return {
        rawStart: normToRaw[idx].rawStart,
        rawEnd: normToRaw[idx + len - 1].rawEnd,
      }
    }
    searchStartNorm = idx + chunkText.length
  }
  return null
}

export interface TtsChunkLike {
  type?: string
  text?: string
  offset?: number
  duration?: number
}

export interface SentencePosition {
  sentenceStart: number
  sentenceEnd: number
}

export interface WordPosition {
  wordStart: number
  wordEnd: number
}

export const findWordPosition = (
  rawText: string,
  chunks: TtsChunkLike[] | undefined,
  currentTime: number | undefined,
  baseOffset: number,
): WordPosition | null => {
  if (!rawText || !chunks?.length || currentTime == null) {
    return null
  }
  const wordChunks = chunks.filter(
    (c): c is TtsChunkLike & { text: string } =>
      c.type === 'WordBoundary' && c.text != null && c.offset != null && c.duration != null,
  )
  if (wordChunks.length === 0) {
    return null
  }
  const range = findChunkInRawText(rawText, wordChunks, currentTime)
  if (!range || range.rawEnd <= range.rawStart) {
    return null
  }
  return {
    wordStart: baseOffset + range.rawStart,
    wordEnd: baseOffset + range.rawEnd,
  }
}

export const findSentencePosition = (
  rawText: string,
  chunks: TtsChunkLike[] | undefined,
  currentTime: number | undefined,
  baseOffset: number,
): SentencePosition | null => {
  if (!rawText || !chunks?.length || currentTime == null) {
    return null
  }
  const sentenceChunks = chunks.filter(
    (c): c is TtsChunkLike & { text: string } =>
      c.type === 'SentenceBoundary' && c.text != null && c.offset != null && c.duration != null,
  )
  if (sentenceChunks.length > 0) {
    const range = findChunkInRawText(rawText, sentenceChunks, currentTime)
    if (range && range.rawEnd > range.rawStart) {
      return {
        sentenceStart: baseOffset + range.rawStart,
        sentenceEnd: baseOffset + range.rawEnd,
      }
    }
  }
  const wordPos = findWordPosition(rawText, chunks, currentTime, baseOffset)
  if (!wordPos) {
    return null
  }
  const wordRawStart = wordPos.wordStart - baseOffset
  const segments = splitToSentences(rawText)
  for (const seg of segments) {
    const segEnd = seg.offset + seg.length
    if (seg.offset <= wordRawStart && wordRawStart < segEnd) {
      return {
        sentenceStart: baseOffset + seg.offset,
        sentenceEnd: baseOffset + segEnd,
      }
    }
  }
  return null
}

export const combineSegments = (segments: TextSegment[], maxByteLength: number): TextSegment[] => {
  const combinedSegments: TextSegment[] = []
  let currentSegment: TextSegment | null = null
  for (const segment of segments) {
    if (currentSegment == null) {
      currentSegment = { ...segment }
      continue
    }
    const byteLength = getByteLength(currentSegment.rawText)
    if (byteLength >= maxByteLength) {
      combinedSegments.push(currentSegment)
      currentSegment = { ...segment }
      continue
    }
    const gapLength = Math.max(0, segment.offset - (currentSegment.offset + currentSegment.length))
    const gap = gapLength > 0 ? '\n'.repeat(gapLength) : ''
    currentSegment.text += `\n${segment.text}`
    currentSegment.rawText += gap + segment.rawText
    currentSegment.length += gapLength + segment.length
  }
  if (currentSegment != null) {
    combinedSegments.push(currentSegment)
  }
  return combinedSegments
}
