import { Language } from '@foxycape/core/kernal'
import type { TranslateQuality } from '@/storage/models/fulltextTranslation'

/** Progress item when a single stream translation completes (`index` is the index within the current batch) */
export type TranslateProgressItem = {
  index: number
  translatedContent: string
}

/** Translation progress callback; recommended range 0–1; in streaming mode may include a completed item */
export type TranslateProgressCallback = (progress: number, item?: TranslateProgressItem) => void

export type ITranslator = {
  /** Platform type, e.g. edgemt or ai */
  get type(): string
  /** Initialize */
  initialize: () => Promise<void>
  /**
   * Translate
   * @param input
   * @param options Translation options
   * @param progressCallback Progress callback; argument range 0–1
   * @param abortController Abort an in-progress translation request
   */
  translateTo: (
    input: TranslateInput,
    options?: TranslateOptions,
    progressCallback?: TranslateProgressCallback,
    abortController?: AbortController,
  ) => Promise<TranslateResult>

  /**
   * Translate
   * @param to Target language
   * @param texts
   * @param options Translation options
   * @param progressCallback Progress callback; argument range 0–1
   * @param abortController Abort an in-progress translation request
   */
  translate: (
    to: string,
    texts: string[],
    options?: TranslateOptions,
    progressCallback?: TranslateProgressCallback,
    abortController?: AbortController,
  ) => Promise<TranslateResult>

  /**
   * Get the localized list of translation languages
   * @param code
   */
  getLanguages: (code: string) => Promise<Language[]>

  /**
   * Get the language object for the given code
   * @param code
   * @param languages Look up within the provided language list
   */
  getLanguage: (code: string, languages?: Language[]) => Promise<Language>
}

export type { TranslateQuality }

export class TranslateOptions {
  /** Translation platform type, e.g. edgemt or ai */
  type?: string
  /** LLM platform ID when using AI translation */
  platformId?: string
  /** Model */
  model?: string
  /** Optional: book-level translation notes (genre, terminology, name style, etc.), produced by the caller */
  translationHint?: string
  /** Locked book terminology. Used in the AI prompt only; excluded from cache keys. */
  translationGlossary?: string
  /** Optional: model quality; default medium; allowed values: medium, high, low */
  quality?: TranslateQuality
  /** Whether to keep extra blank lines; by default consecutive blank lines are removed */
  reserveBlankLine?: boolean
  /** Optional: max completion tokens; default 8000 */
  max_completion_tokens?: number
}

/**
 * Serialize `TranslateOptions` to a stable JSON string (sorted keys) for use as a cache key, etc.
 */
const CACHE_KEY_OMITTED_OPTIONS = new Set(['translationGlossary'])

export const serializeTranslateOptionsForCacheKey = (options?: TranslateOptions): string => {
  if (!options) {
    return '{}'
  }
  const src = options as Record<string, unknown>
  const keys = Object.keys(src).sort()
  const out: Record<string, unknown> = {}
  for (const k of keys) {
    if (CACHE_KEY_OMITTED_OPTIONS.has(k)) {
      continue
    }
    const v = src[k]
    if (typeof v === 'function' || typeof v === 'symbol') {
      continue
    }
    out[k] = v
  }
  return JSON.stringify(out)
}

/** Whether this is a deliberate abort in the translation flow, or invalidation from the same-document update queue */
export const isTranslateAbortError = (e: unknown): boolean =>
  e instanceof Error && e.name === 'AbortError'

export const throwIfTranslateAborted = (abortController?: AbortController | null): void => {
  if (abortController?.signal.aborted) {
    const err = new Error('Aborted')
    err.name = 'AbortError'
    throw err
  }
}

export class TranslateInput {
  /** Target language */
  to: string
  texts: string[]
}

export class TranslateResult {
  outputs: TranslateOutput[]
  /** Translation platform type, e.g. edgemt or ai */
  type?: string
  /** LLM platform ID when using AI translation */
  platformId?: string
  /** Model */
  model?: string
}

export class TranslateOutput {
  translatedContent: string
  characterCount: number
}

export class TranlateLanguageMapping {
  sourceLanguage: string
  targetLanuage: string
}

export class TranslateLanguage {
  code: string
  languages: Language[]
}

export class TranslatePlatform {
  /** Platform type, e.g. edgemt or ai */
  type: string
  /** Platform name, e.g. Microsoft or AI */
  title: string
  languages: Language[]
}

export const EdgeMTPlatformName = 'edgemt'
export const AiPlatformName = 'ai'
