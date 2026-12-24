import type { Component, InjectionKey, Ref } from 'vue'
import type { Reader } from '@foxycape/core/kernal'
import type { ReaderClickFormat } from './readerClickFormat'


export type BookTextDirection = 'ltr' | 'rtl'

export type ReaderProgressSnapshot = {
  progressText: string
  pagesText: string
  pageCountText: string
  chapterTitle: string
  chapterTranslatedTitle: string
  scrubPercent: number
  scrubChapterLabel: string
}

export type FlipAvailability = {
  previous: boolean
  next: boolean
  rtl: boolean
  enabled: boolean
}

export type TranslateFn = (
  key: string,
  fallback: string,
  vars?: Record<string, string | number>,
) => string

export type FormatChrome = {
  bookTextDirection: BookTextDirection
  chromeTextDirection: BookTextDirection
  supportsReadingFormat: boolean
  supportsZoom: boolean
  trackTtsExtract: boolean
  showThumbnails: boolean
  readProgress: (reader: Reader, t: TranslateFn) => Promise<ReaderProgressSnapshot>
  readFlipState: (reader: Reader) => Promise<FlipAvailability>
  bindInput: (reader: Reader) => () => void
  createClickFormat: (reader: Reader) => ReaderClickFormat
  readVisibleDocUrl: (reader: Reader) => string
  readLanguageSample: (reader: Reader) => string
  mapTtsOffset: (
    reader: Reader,
    url: string,
    offset: number,
    fromTranslation: boolean,
    toTranslation: boolean,
  ) => Promise<number>
  tools?: Component
  zoom?: Component
  progressExtra?: Component
  settings?: Component
  format?: Component
  thumbnails?: Component
  overlay?: Component
  dismissOverlay?: () => void
}

export const FORMAT_CHROME_KEY: InjectionKey<Ref<FormatChrome | null>> = Symbol('formatChrome')

export const emptyProgress = (): ReaderProgressSnapshot => ({
  progressText: '',
  pagesText: '',
  pageCountText: '',
  chapterTitle: '',
  chapterTranslatedTitle: '',
  scrubPercent: 0,
  scrubChapterLabel: '',
})

export const emptyFlip = (): FlipAvailability => ({
  previous: false,
  next: false,
  rtl: false,
  enabled: false,
})
