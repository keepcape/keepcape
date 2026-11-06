import { Language } from '@foxycape/core/kernal'
import type { IKVStorage } from '@/storage/IKVStorage'
import { removeAll } from '@foxycape/core/kernal/common/array'
import { formatText } from '@foxycape/core/kernal/common/text'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import {
  EdgeMTPlatformName,
  type ITranslator,
  TranslateInput,
  TranslateLanguage,
  type TranslateOptions,
  TranslateResult,
  type TranslateProgressCallback,
  isTranslateAbortError,
  throwIfTranslateAborted,
} from './ITranslator'
import { validateTranslateResult } from './validator'

/** Max ratio of empty translation outputs allowed for per-node retry */
const EMPTY_TRANSLATION_RETRY_RATIO = 0.1

export type EdgeTranslatorDeps = {
  httpClient: IHttpClient
  storage: IKVStorage
}

export class EdgeTranslator implements ITranslator {
  private readonly TranslateUrl =
    'https://edge.microsoft.com/translate/translatetext?to={to}&isEnterpriseClient=false'
  private readonly TranslateLanguagesUrl =
    'https://api.cognitive.microsofttranslator.com/languages?api-version=3.0&scope=translation'
  private readonly tableName = 'translator-languages'
  private toLanguageMappings = new Map<string, string>()

  constructor(private readonly deps: EdgeTranslatorDeps) {
    this.toLanguageMappings.set('zh', 'zh-Hans')
    this.toLanguageMappings.set('zh-cn', 'zh-Hans')
    this.toLanguageMappings.set('zho', 'zh-Hans')
    this.toLanguageMappings.set('zh-tw', 'zh-Hant')
    this.toLanguageMappings.set('zh-hk', 'zh-Hant')
  }

  get type(): string {
    return EdgeMTPlatformName
  }

  async initialize(): Promise<void> {
    // No-op
  }

  async translateTo(
    input: TranslateInput,
    options?: TranslateOptions,
    progressCallback?: TranslateProgressCallback,
    abortController?: AbortController,
  ): Promise<TranslateResult> {
    return await this.translate(input?.to, input?.texts, options, progressCallback, abortController)
  }

  async translate(
    to: string,
    texts: string[],
    options?: TranslateOptions,
    progressCallback?: TranslateProgressCallback,
    abortController?: AbortController,
  ): Promise<TranslateResult> {
    try {
      return await this.internalTranslate(to, texts, options, progressCallback, abortController)
    } catch (e) {
      if (isTranslateAbortError(e)) {
        throw e
      }
      if ((e as { status?: number })?.status == 401) {
        // Retry only once to avoid an infinite loop
        return await this.internalTranslate(to, texts, options, progressCallback, abortController)
      }
      throw e
    }
  }

  private async internalTranslate(
    to: string,
    texts: string[],
    options?: TranslateOptions,
    progressCallback?: TranslateProgressCallback,
    abortController?: AbortController,
    allowEmptyRetry = true,
  ): Promise<TranslateResult> {
    throwIfTranslateAborted(abortController)
    texts?.forEach((x) => x.trim())
    texts = texts?.filter((x) => x != '')
    const result = new TranslateResult()
    result.outputs = []
    const input = new TranslateInput()
    input.to = to
    input.texts = texts
    if (!input?.texts?.length) {
      progressCallback?.(1)
      return result
    }

    let body: string[]
    if (options?.reserveBlankLine) {
      body = input.texts
    } else {
      body = input.texts.map((x) => formatText(x?.trim(), { removeConsecutiveBlankLine: true }))
    }

    const targetLanuage = this.toLanguageMappings.get(input.to) ?? input.to
    const postUrl = this.TranslateUrl.replace('{to}', targetLanuage)
    try {
      progressCallback?.(0)
      const edgeResult = await this.deps.httpClient.post(postUrl, body, {
        requestBodyType: 'raw',
        abortController,
      })
      for (let i = 0; i < edgeResult.length; i++) {
        const translation = edgeResult[i].translations[0] // Only one translation is returned because there is a single "to" parameter

        const sourceTextLength = translation.sentLen.srcSentLen.reduce(
          (a: number, b: number) => a + b,
        )
        const translatedContent = translation.text?.trim() ?? ''
        result.outputs.push({ translatedContent, characterCount: sourceTextLength })
        progressCallback?.((i + 1) / edgeResult.length, {
          index: i,
          translatedContent,
        })
      }
      if (!validateTranslateResult(result) && allowEmptyRetry) {
        const emptyIndices = result.outputs
          .map((output, index) => (!output.translatedContent?.trim() ? index : -1))
          .filter((index) => index >= 0)
        const emptyRatio = emptyIndices.length / result.outputs.length
        if (emptyRatio > 0 && emptyRatio <= EMPTY_TRANSLATION_RETRY_RATIO) {
          const retryTexts = emptyIndices.map((i) => input.texts[i])
          const retryResult = await this.internalTranslate(
            to,
            retryTexts,
            options,
            undefined,
            abortController,
            false,
          )
          for (let j = 0; j < retryResult.outputs.length; j++) {
            result.outputs[emptyIndices[j]] = retryResult.outputs[j]
          }
        }
      }
      if (!validateTranslateResult(result)) {
        throw new Error(`Translation has empty outputs.`)
      }
      return result
    } finally {
      if (!abortController?.signal.aborted) {
        progressCallback?.(1)
      }
    }
  }

  private unsupportedLanguages = ['sr-Cyrl', 'sr-Latn']

  async getLanguages(code: string): Promise<Language[]> {
    let translateLanguage = await this.deps.storage.get<TranslateLanguage>(this.tableName, code)
    if (translateLanguage) {
      return translateLanguage.languages
    }
    translateLanguage = new TranslateLanguage()
    translateLanguage.code = code
    translateLanguage.languages = []
    try {
      const result = await this.deps.httpClient.get(this.TranslateLanguagesUrl, {
        responseType: 'json',
        headers: { 'Accept-Language': code, 'Content-Type': 'application/json' },
      })
      if (!result) {
        return translateLanguage.languages
      }
      const translation = result['translation']
      const codes = Object.keys(translation)
      for (let i = 0; i < codes.length; i++) {
        const langCode = codes[i]
        const l = translation[langCode]
        const language = new Language(langCode, l.name, l.nativeName, l.dir)
        translateLanguage.languages.push(language)
      }
      removeAll(translateLanguage.languages, (x) => this.unsupportedLanguages.includes(x.code))
      translateLanguage.languages = translateLanguage.languages.sort((a, b) =>
        a.title.localeCompare(b.title),
      )
      await this.deps.storage.set<TranslateLanguage>(this.tableName, code, translateLanguage)
      return translateLanguage.languages
    } catch {
      return translateLanguage.languages
    }
  }

  async getLanguage(code: string, languages?: Language[]): Promise<Language> {
    if (!languages) {
      languages = await this.getLanguages(code)
    }
    const targetLanuage = this.toLanguageMappings.get(code) ?? code
    let language = languages.find((x) => x.code == targetLanuage)
    if (language) {
      return language
    }
    code = code.split('-')[0]
    language = languages.find((x) => x.code == code)
    if (language) {
      return language
    }
    code = 'en'
    language = languages.find((x) => x.code == code)
    if (language) {
      return language
    }
    return new Language('en', 'English', 'English', 'ltr')
  }
}
