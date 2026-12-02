import { describe, expect, it } from 'vitest'
import { AiPlatformName, EdgeMTPlatformName } from '@/services/translator/ITranslator'
import {
  applyConfirmedTranslationStart,
  applyReadingTranslationStart,
  createDefaultFulltextPrefs,
  shouldShowAiQualityHint,
} from '@/fulltext-translate/prefs'

describe('applyReadingTranslationStart', () => {
  it('starts as in-text comparison in the UI language', () => {
    const current = createDefaultFulltextPrefs('en')
    const next = applyReadingTranslationStart(current, 'zh-cn')
    expect(next.enabled).toBe(true)
    expect(next.translationDisplayMode).toBe('internal-comparison')
    expect(next.targetLanguage).toBe('zh-cn')
    expect(next.offerDismissed).toBe(false)
    expect(next.type).toBe(current.type)
  })

  it('does not change the global default display mode', () => {
    expect(createDefaultFulltextPrefs().translationDisplayMode).toBe('internal-comparison')
    expect(createDefaultFulltextPrefs().enabled).toBe(false)
  })
})

describe('applyConfirmedTranslationStart', () => {
  it('keeps the display mode chosen in settings', () => {
    const draft = {
      ...createDefaultFulltextPrefs('en'),
      translationDisplayMode: 'internal-comparison' as const,
      translationStyleLevel: 'strong' as const,
    }
    const next = applyConfirmedTranslationStart(draft)
    expect(next.enabled).toBe(true)
    expect(next.translationDisplayMode).toBe('internal-comparison')
    expect(next.translationStyleLevel).toBe('strong')
    expect(next.targetLanguage).toBe(draft.targetLanguage)
    expect(next.type).toBe(draft.type)
  })
})

describe('shouldShowAiQualityHint', () => {
  it('shows once for a non-AI engine', () => {
    expect(shouldShowAiQualityHint({ type: EdgeMTPlatformName })).toBe(true)
    expect(shouldShowAiQualityHint({ type: EdgeMTPlatformName, aiQualityHintDismissed: false })).toBe(true)
  })

  it('hides after dismiss or when AI is already selected', () => {
    expect(shouldShowAiQualityHint({ type: EdgeMTPlatformName, aiQualityHintDismissed: true })).toBe(false)
    expect(shouldShowAiQualityHint({ type: AiPlatformName })).toBe(false)
    expect(shouldShowAiQualityHint({ type: AiPlatformName, aiQualityHintDismissed: true })).toBe(false)
  })
})
