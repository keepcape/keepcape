import { formatText, isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { splitToSentences, type TextSegment } from '@foxycape/core/kernal/services/text/splitter'
import { yieldToMain } from '@foxycape/core/kernal/web/scheduler'
import type { SpineTextResult } from '@/services/texts/ITextBuilder'
import type { TtsTextFetchOptions } from '../../ITtsTextProvider'
import { SpeechLocation, Utterance, type UtteranceExtra } from '../../TtsSettings'
import { combineSegments } from './textPosition'

export interface TtsStartPosition {
  url: string
  offset: number
}

export type ResolveSpineBreaks = (text: string, breaks?: number[]) => number[]

export type BuildUtterancesOptions = TtsTextFetchOptions & {
  preferStructuralBreaks?: boolean
  resolveBreaks?: ResolveSpineBreaks
}

export const resolveStartPosition = (
  position?: Utterance | SpeechLocation,
  fallback?: TtsStartPosition,
): TtsStartPosition | undefined => {
  if (position instanceof SpeechLocation) {
    const target = position
    const offset =
      typeof target.position === 'number'
        ? target.position
        : fallback?.offset ?? 0
    return { url: target.url, offset }
  }
  if (position && 'extra' in position) {
    return {
      url: position.extra?.url ?? fallback?.url ?? '',
      offset: position.extra?.endOffset ?? position.extra?.offset ?? 0,
    }
  }
  return fallback
}

const formatSpeakText = (text: string) =>
  formatText(text?.trim(), {
    removeCJWhitespace: true,
    removeConsecutiveBlankLine: true,
    removeConsecutiveWhitespaceCharacters: true,
    combineLines: true,
    convertEOLToCRLF: true,
  }) ?? ''

const toSpeakSegments = (rawSegments: TextSegment[], options?: TtsTextFetchOptions) => {
  const cleaned = rawSegments
    .map((segment) => ({ ...segment, text: formatSpeakText(segment.text) }))
    .filter((segment) => segment.text.trim() !== '')
  if (options?.isStart && cleaned.length > 3) {
    return [...cleaned.slice(0, 3), ...combineSegments(cleaned.slice(3), 256)]
  }
  return options?.isStart ? cleaned : combineSegments(cleaned, 256)
}

const splitSliceToSentences = (text: string, startOffset: number): TextSegment[] => {
  if (isNullOrWhiteSpace(text)) {
    return []
  }
  const usableOffset = startOffset > 0 && startOffset < text.length ? startOffset : 0
  const slice = text.slice(usableOffset)
  if (!slice.trim()) {
    return []
  }
  return splitToSentences(slice).map((segment) => ({
    ...segment,
    offset: usableOffset + segment.offset,
  }))
}

const splitByBreaks = (text: string, breaks: number[], startOffset: number) => {
  const points = [0, ...breaks, text.length]
  const blocks: Array<{ text: string; offset: number }> = []
  for (let i = 0; i < points.length - 1; i++) {
    const from = points[i]
    const to = points[i + 1]
    if (to <= startOffset) {
      continue
    }
    const sliceFrom = Math.max(from, startOffset)
    const chunk = text.slice(sliceFrom, to)
    if (!chunk) {
      continue
    }
    blocks.push({ text: chunk, offset: sliceFrom })
  }
  return blocks
}

export const splitSpineText = (text: string, startOffset: number, options?: TtsTextFetchOptions): TextSegment[] =>
  toSpeakSegments(splitSliceToSentences(text, startOffset), options)

export const splitFlowSpineText = (
  text: string,
  startOffset: number,
  breakOffsets: number[] | undefined,
  options?: TtsTextFetchOptions & { resolveBreaks?: ResolveSpineBreaks },
): TextSegment[] => {
  if (isNullOrWhiteSpace(text)) {
    return []
  }
  const usableOffset = startOffset > 0 && startOffset < text.length ? startOffset : 0
  if (usableOffset > 0 && !text.slice(usableOffset).trim()) {
    return []
  }
  const breaks = options?.resolveBreaks
    ? options.resolveBreaks(text, breakOffsets)
    : breakOffsets ?? []
  const rawSegments: TextSegment[] = []
  for (const block of splitByBreaks(text, breaks, usableOffset)) {
    rawSegments.push(...splitSliceToSentences(block.text, 0).map((segment) => ({
      ...segment,
      offset: block.offset + segment.offset,
    })))
  }
  return toSpeakSegments(rawSegments, options)
}

export const buildUtterancesFromSpine = async (
  spines: SpineTextResult[],
  start: TtsStartPosition | undefined,
  instanceId: string,
  options?: BuildUtterancesOptions,
  extra?: (spine: SpineTextResult) => Partial<UtteranceExtra>,
): Promise<Utterance[]> => {
  const startIndex = start ? spines.findIndex((item) => item.url === start.url) : 0
  const fromIndex = startIndex >= 0 ? startIndex : 0
  const utterances: Utterance[] = []
  for (let i = fromIndex; i < spines.length; i++) {
    const spine = spines[i]
    const offset = start && spine.url === start.url ? start.offset : 0
    const segments = options?.preferStructuralBreaks
      ? splitFlowSpineText(spine.text, offset, spine.breaks, options)
      : splitSpineText(spine.text, offset, options)
    for (const segment of segments) {
      const utterance = new Utterance(segment.text, {
        url: spine.url,
        offset: segment.offset,
        endOffset: segment.offset + segment.length,
        ...extra?.(spine),
      })
      utterance.rawText = segment.rawText
      utterance.textSourceId = instanceId
      utterances.push(utterance)
    }
    await yieldToMain()
  }
  return utterances
}
