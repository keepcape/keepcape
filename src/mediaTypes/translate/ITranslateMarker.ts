import type { Language } from '@foxycape/core/kernal'
import type { Mark } from '@/mark/Mark'
import type { TranslateMark, TranslateRecord } from '@/services/translator/TranslateMark'

export type UpsertTranslateMarkerRecordInput = {
  mark: TranslateMark
  engine: string
  language: Language
  translatedText: string
}

/**
 * Reader-layer marker for selection translations.
 * Reuses mark location fields and `goto`, but never paints a highlight.
 */
export type ITranslateMarker = {
  initialize: () => Promise<void>
  dispose: () => Promise<void>
  describeSelection: (
    range: Range | null,
    text: string,
    existingMark?: Mark,
  ) => Promise<TranslateMark | undefined>
  findRecord: (
    markId: string,
    engine: string,
    languageCode: string,
  ) => Promise<TranslateRecord | undefined>
  upsertRecord: (input: UpsertTranslateMarkerRecordInput) => Promise<TranslateRecord | undefined>
  getMark: (markId: string) => Promise<TranslateMark | undefined>
  getMarks: () => Promise<TranslateMark[]>
  deleteMark: (markId: string) => Promise<void>
  deleteMarks: (markIds: string[]) => Promise<void>
  deleteRecord: (markId: string, recordId: string) => Promise<void>
  goto: (mark: TranslateMark) => Promise<void>
}
