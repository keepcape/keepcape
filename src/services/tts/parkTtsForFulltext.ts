import type { TranslationDisplayMode } from '@/storage/models/fulltextTranslation'

export type ParkedTtsResume = {
  url: string
  offset: number
  fromTranslation: boolean
  wantTranslation: boolean
}

export const shouldParkTtsWhenFulltextChanges = (input: {
  ttsActive: boolean
  turningOn: boolean
  translating: boolean
}): boolean => input.ttsActive && (input.turningOn || input.translating)

export const resolveTtsListenLayer = (input: {
  fulltextEnabled: boolean
  displayMode: TranslationDisplayMode
  preferTranslation: boolean
}): boolean => {
  if (!input.fulltextEnabled) {
    return false
  }
  if (input.displayMode === 'only-translation') {
    return true
  }
  return input.preferTranslation
}
