import type { ContentRange } from '@foxycape/core/kernal/ContentRange'
import { Language } from '@foxycape/core/kernal'
import type { Mark } from '@/services/mark/Mark'
import { computeUniqueId, getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { TranslateMark, TranslateRecord } from '@/storage/models/translateMark'
import {
  TranslateMarkStyleName,
  TranslateMarkType,
} from '@/storage/models/translateMark'

export type { TranslateMark, TranslateRecord }
export {
  TranslateMarkStyleName,
  TranslateMarkType,
  translateMarkMatchesKeyword,
} from '@/storage/models/translateMark'

export type TranslateAnchor = {
  markId: string
  simpleId: string
  text: string
  contentRange: ContentRange
  url?: string
  pageNumber?: number
  navUrl?: string
  navTitle?: string
  progress?: number
  pdfDest?: string
  imageUrl?: string
  ownerId?: string
}

export type UpsertTranslateRecordInput = {
  engine: string
  language: Language
  translatedText: string
}

export const serializeTranslateContentRange = (range: ContentRange): string => {
  if (range.kind === 'reflowable') {
    return `reflowable|${range.start.tagName}:${range.start.tagIndex}:${range.start.textOffset}|${range.end.tagName}:${range.end.tagIndex}:${range.end.textOffset}`
  }
  if (range.kind === 'fixed') {
    return `fixed|${range.geometries.map((item) => `${item.pageNumber}:${item.coords.join(',')}`).join('|')}`
  }
  return `media|${range.start.time}:${range.start.trackId ?? ''}|${range.end.time}:${range.end.trackId ?? ''}`
}

export const computeTranslateMarkId = (
  simpleId: string,
  url: string | undefined,
  contentRange: ContentRange,
  text: string,
): string =>
  computeUniqueId(
    `translate|${simpleId}|${url ?? ''}|${serializeTranslateContentRange(contentRange)}|${text}`,
  )

export const toPersistableLanguage = (language: Language): Language =>
  ({
    code: language.code ?? '',
    title: language.title ?? language.code ?? '',
    nativeTitle: language.nativeTitle,
    dir: language.dir,
  }) as Language

export const getTranslateRecordLanguageCode = (record: TranslateRecord): string =>
  record.language?.code ||
  (record as { targetLanguage?: string }).targetLanguage ||
  ''

export const buildTranslateMark = (input: TranslateAnchor): TranslateMark => {
  const now = Date.now()
  const pageNumber =
    input.pageNumber ??
    (input.contentRange.kind === 'fixed' ? input.contentRange.geometries[0]?.pageNumber : undefined)
  return {
    markId: input.markId,
    simpleId: input.simpleId,
    type: TranslateMarkType,
    text: input.text,
    styleName: TranslateMarkStyleName,
    contentRange: input.contentRange,
    pageNumber,
    url: input.url,
    navUrl: input.navUrl,
    navTitle: input.navTitle,
    progress: input.progress,
    pdfDest: input.pdfDest,
    imageUrl: input.imageUrl,
    ownerId: input.ownerId,
    results: [],
    createdAt: now,
    updatedAt: now,
  }
}

export const buildTranslateMarkFromMark = (
  simpleId: string,
  text: string,
  source: Pick<
    Mark,
    | 'markId'
    | 'contentRange'
    | 'text'
    | 'url'
    | 'pageNumber'
    | 'navUrl'
    | 'navTitle'
    | 'progress'
    | 'pdfDest'
    | 'imageUrl'
  >,
): TranslateMark | undefined => {
  const markId = source.markId?.trim()
  if (!source.contentRange || !markId) {
    return undefined
  }
  const sourceText = text.trim() || source.text
  if (!sourceText) {
    return undefined
  }
  return buildTranslateMark({
    markId,
    simpleId,
    text: sourceText,
    contentRange: source.contentRange,
    url: source.url,
    pageNumber: source.pageNumber,
    navUrl: source.navUrl,
    navTitle: source.navTitle,
    progress: source.progress,
    pdfDest: source.pdfDest,
    imageUrl: source.imageUrl,
  })
}

export const upsertTranslateRecord = (
  mark: TranslateMark,
  input: UpsertTranslateRecordInput,
): TranslateRecord => {
  const now = Date.now()
  const language = toPersistableLanguage(input.language)
  if (!mark.results) {
    mark.results = []
  }
  const existing = mark.results.find(
    (item) => item.engine === input.engine && getTranslateRecordLanguageCode(item) === language.code,
  )
  if (existing) {
    existing.translatedText = input.translatedText
    existing.language = language
    existing.updatedAt = now
    mark.updatedAt = now
    return existing
  }
  const record: TranslateRecord = {
    id: getRandomId(),
    engine: input.engine,
    language,
    translatedText: input.translatedText,
    updatedAt: now,
  }
  mark.results.push(record)
  mark.updatedAt = now
  return record
}

export const removeTranslateRecord = (mark: TranslateMark, recordId: string): boolean => {
  if (!recordId || !mark.results?.length) {
    return false
  }
  const next = mark.results.filter((item) => item.id !== recordId)
  if (next.length === mark.results.length) {
    return false
  }
  mark.results = next
  mark.updatedAt = Date.now()
  return true
}

export const findTranslateRecord = (
  mark: TranslateMark | undefined,
  engine: string,
  languageCode: string,
): TranslateRecord | undefined =>
  mark?.results?.find(
    (item) =>
      item.engine === engine &&
      getTranslateRecordLanguageCode(item) === languageCode &&
      !!item.translatedText.trim(),
  )

