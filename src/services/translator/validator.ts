import { TranslateResult } from './ITranslator'

export const validateTranslateResult = (result: TranslateResult): boolean => {
  if (!result?.outputs?.length) {
    return false
  }
  return !result.outputs.some((x) => !x.translatedContent?.trim())
}
