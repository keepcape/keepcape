import type { NavPoint, TextFormatOptions } from '@foxycape/core/kernal'

export interface SingleNavPointSection {
  text?: string
  startFileIndex?: number
  startTextOffset?: number
  endFileIndex?: number
  endTextOffset?: number
}

export interface NavPointSection extends SingleNavPointSection {
  startNavPonit?: NavPoint
  endNavPonit?: NavPoint
  children?: NavPointSection[]
}

export interface SpineTextFormatOptions extends TextFormatOptions {
  appendTextLocation?: boolean
}

export interface SpineTextResult {
  url: string
  text: string
  length: number
  fileIndex: number
  /** Structural break offsets in `text` (block / br). Same coordinate space as textContent. */
  breaks?: number[]
}

export const createSpineTextResult = (
  url: string,
  text: string,
  fileIndex: number,
  breaks?: number[],
): SpineTextResult => {
  const result: SpineTextResult = {
    url,
    text,
    length: text.length,
    fileIndex,
  }
  if (breaks) {
    result.breaks = breaks
  }
  return result
}

export interface ITextBuilder {
  getNavPointText: (
    startNavPoint: NavPoint,
    endNavPoint?: NavPoint | null,
    options?: TextFormatOptions,
  ) => Promise<NavPointSection>
  getNavPointTexts: (
    options?: TextFormatOptions,
    extractingCallback?: (total: number, index: number, navPointText: NavPointSection) => Promise<void>,
  ) => Promise<NavPointSection[]>
  getSpineTexts: (
    options?: TextFormatOptions,
    extractingCallback?: (total: number, index: number, url: string, text: string) => Promise<void>,
  ) => Promise<SpineTextResult[]>
  getSpineText: (url: string, options?: TextFormatOptions) => Promise<SpineTextResult>
  getSingleNavPointText: (
    navPoint: NavPoint,
    options?: TextFormatOptions,
  ) => Promise<SingleNavPointSection>
  getPartialSpineText: (
    startFileIndex: number,
    startTextOffset: number,
    endFileIndex: number,
    endTextOffset: number,
    options?: SpineTextFormatOptions,
  ) => Promise<string>
}
