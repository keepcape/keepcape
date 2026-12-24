export type TextTranslateSegment = {
  key: string
  translatedText: string
}

export type TranslateQuality = 'low' | 'medium' | 'high'

export type TranslationDisplayMode = 'only-translation' | 'internal-comparison'

export type TranslationStyleLevel = 'subtle' | 'standard' | 'strong'

export type FulltextTranslatePrefs = {
  enabled: boolean
  type: string
  targetLanguage: string
  quality: TranslateQuality
  translationDisplayMode: TranslationDisplayMode
  translationStyleLevel: TranslationStyleLevel
  offerDismissed?: boolean
  aiQualityHintDismissed?: boolean
}
