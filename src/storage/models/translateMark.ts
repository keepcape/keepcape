import type { Language } from '@foxycape/core/kernal'
import type { Mark } from './mark'

export const TranslateMarkType = 'translate'
export const TranslateMarkStyleName = 'translate'

export type TranslateRecord = {
  id: string
  engine: string
  language: Language
  translatedText: string
  updatedAt: number
}

export type TranslateMark = Mark & {
  type: typeof TranslateMarkType
  results: TranslateRecord[]
  ownerId?: string
}

export const translateMarkMatchesKeyword = (
  mark: Pick<TranslateMark, 'text' | 'results'>,
  keyword: string,
): boolean => {
  const needle = keyword.trim().toLowerCase()
  if (!needle) {
    return true
  }
  if ((mark.text ?? '').toLowerCase().includes(needle)) {
    return true
  }
  return (mark.results ?? []).some((item) => item.translatedText.toLowerCase().includes(needle))
}
