import { validateTranslateResult } from '@/services/translator/validator'
import type { TextTranslateResult } from './types'

export { validateTranslateResult }

export const validateTextTranslateResult = (result: TextTranslateResult | null | undefined): boolean => {
  if (!result || !Array.isArray(result.segments)) {
    return false
  }
  return result.segments.every(
    (segment) =>
      typeof segment?.key === 'string' && typeof segment.translatedText === 'string',
  )
}
