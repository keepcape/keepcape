import type { IDocument, IDisposable } from '@foxycape/core/kernal'
import { TranslateOptions, type TranslateQuality } from '@/services/translator/ITranslator'

export type ITextTranslator = IDisposable & {
  refreshSettings: (simpleId: string, isThemeChange?: boolean) => Promise<void>
  translate: (
    simpleId: string,
    to: string,
    progressCallback?: TextTranslateProgressCallback,
    abortController?: AbortController,
  ) => Promise<void>
  translateTableOfContents: (
    simpleId: string,
    to: string,
    abortController?: AbortController,
  ) => Promise<void>
  translateDocument: (
    doc: IDocument,
    to: string,
    progressCallback?: TextTranslateDocProgressCallback,
    abortController?: AbortController,
  ) => Promise<void>
  closeTranslate: (simpleId: string) => Promise<void>
  getTranslationHint: (
    simpleId: string,
    to: string,
    platformId?: string,
    model?: string,
    abortController?: AbortController,
  ) => Promise<string>
  preprocessDocument: (doc: IDocument) => Promise<void>
  prepareForDocumentLoad: () => void
  listVisibleDocuments: () => IDocument[]
  matchesCurrentOptions: (doc: IDocument, to: string) => Promise<boolean>
  applyCachedTranslation: (doc: IDocument, to: string) => Promise<boolean>
  ensureGlossaryExtracted: (
    simpleId: string,
    to: string,
    abortController?: AbortController,
  ) => Promise<void>
  applyLockedGlossaryToOpenDocuments: () => Promise<void>
}

export type TextTranslateSegment = {
  key: string
  translatedText: string
}

export type TextTranslateResult = {
  simpleId: string
  docUrl: string
  segments: TextTranslateSegment[]
  type?: string
  platformId?: string
  model?: string
  to: string
}

export type TranslationDisplayMode = 'only-translation' | 'internal-comparison'

export type TranslationStyleLevel = 'subtle' | 'standard' | 'strong'

export type TextTranslateOptions = TranslateOptions & {
  translationDisplayMode?: TranslationDisplayMode
}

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

export type TextTranslateSegmentCounts = { translated: number; total: number }
export type TextTranslateDocProgress = {
  docUrl: string
  progress: number
  translated?: number
  total?: number
}
export type TextTranslateDocProgressCallback = (
  docUrl: string,
  progress: number,
  counts?: TextTranslateSegmentCounts,
) => void
export type TextTranslateProgressCallback = (total: number, docs: TextTranslateDocProgress[]) => void

export const FULLTEXT_TOC_TRANSLATE_CHANGE = 'fulltextTocTranslateChange'
export const FULLTEXT_GLOSSARY_CHANGE = 'fulltextGlossaryChange'

export const DEFAULT_TRANSLATION_STYLE_LEVEL: TranslationStyleLevel = 'standard'
