import type { IDocument, IEventEmitter, NavPoint, Reader } from '@foxycape/core/kernal'
import { cutString, formatText, getByteLength } from '@foxycape/core/kernal/common/text'
import { computeUniqueId, getRandomId } from '@foxycape/core/kernal/common/uuid'
import { useLlmClient, useModelProvider } from '@/ai/llm'
import { isAiAccessDeniedError } from '@/ai/llm/error'
import { getTextBuilder } from '@/services/texts'
import {
  AiPlatformName,
  EdgeMTPlatformName,
  type ITranslator,
  type TranslateOptions,
  type TranslateResult,
  isTranslateAbortError,
  serializeTranslateOptionsForCacheKey,
  throwIfTranslateAborted,
} from '@/services/translator/ITranslator'
import { getSimpleId } from '@/mediaTypes/relatedId'
import { useTranslator } from '@/services/translator/useTranslator'
import type { AiTranslatorContextDeps } from '@/services/translator/useAiTranslator'
import { validateTranslateResult } from '@/services/translator/validator'
import {
  buildFulltextCacheKey,
  buildTocCacheKey,
  loadCachedGroupResult,
  loadCachedTocPayload,
  loadCachedTranslationResult,
  loadTranslationHint,
  saveCachedGroupResult,
  saveCachedTocPayload,
  saveCachedTranslationResult,
  saveTranslationHint,
  type FulltextCachePorts,
} from './cache'
import { extractBookGlossary } from './extractBookGlossary'
import {
  formatStoredReadingBackground,
  type ReadingOrientationPorts,
} from './readingBackground/readingBackground'
import {
  applyGlossaryToTextTranslateResult,
  applyLockedGlossary,
  formatGlossaryPromptBlock,
  loadBookGlossary,
  type BookGlossaryPorts,
} from './glossary'
import type { FulltextTranslatePrefs } from './types'
import {
  FULLTEXT_GLOSSARY_CHANGE,
  FULLTEXT_TOC_TRANSLATE_CHANGE,
  type ITextTranslator,
  type TextTranslateDocProgressCallback,
  type TextTranslateResult,
  type TextTranslateSegment,
} from './types'

export type FulltextTranslateRuntimeDeps = Omit<AiTranslatorContextDeps, 'events'> & {
  events: Pick<IEventEmitter, 'emit' | 'on' | 'off'>
} & FulltextCachePorts &
  BookGlossaryPorts &
  ReadingOrientationPorts

const translatorFor = (deps: FulltextTranslateRuntimeDeps, type: string) =>
  useTranslator(deps, type)

const TRANSLATE_CHUNK_BYTE_LIMIT = 6000
/** Edge can handle ~50000 chars per request; use a safer 20000-char / 40000-byte cap (CJK counts as 2 bytes). */
const EDGE_TRANSLATE_CHUNK_BYTE_LIMIT = 40000
const AI_TRANSLATE_GROUP_MAX_TOKEN_COUNT = 2500
const AI_TRANSLATE_GROUP_FALLBACK_CHAR_LENGTH = 5000
const AI_GROUPING_BATCH_BYTE_LIMIT = 160000
const TRANSLATE_GROUP_CONCURRENCY = 10
const TRANSLATE_BATCH_MAX_ATTEMPTS = 4
const TRANSLATE_BATCH_RETRY_DELAY_MS = 600
const appendReadingBackground = async (
  deps: FulltextTranslateRuntimeDeps,
  simpleId: string,
  hint?: string,
) => {
  const background = await formatStoredReadingBackground(deps, simpleId)
  const combined = [hint?.trim(), background].filter(Boolean).join('\n\n')
  return combined || undefined
}

const BOOK_SAMPLE_HEAD_TAIL = 40000

const cutStringTail = (value: string, maxByteLength: number): string => {
  if (!value) {
    return ''
  }
  const totalBytes = getByteLength(value)
  if (totalBytes <= maxByteLength) {
    return value
  }
  const skipBytes = totalBytes - maxByteLength
  let consumed = 0
  let i = 0
  const length = value.length
  while (i < length && consumed < skipBytes) {
    consumed += value.charCodeAt(i) > 255 ? 2 : 1
    i++
  }
  if (consumed > skipBytes && i > 0) {
    i--
  }
  return value.substring(i)
}

type BlockTranslateItem = { text: string }
type HintJson = {
  hint?: string
  sourceLanguage?: string
  genre?: string
  principles?: string
}
type AiTranslateGroupRange = { start: number; end: number }
type AiTranslateGroupResponse = { groups?: AiTranslateGroupRange[] }
type TranslationHintWaiter = {
  resolve: (hint: string) => void
  reject: (reason: unknown) => void
}

export abstract class BaseTextTranslator implements ITextTranslator {
  abstract refreshSettings(simpleId: string, isThemeChange?: boolean): Promise<void>
  abstract translate(
    simpleId: string,
    to: string,
    progressCallback?: (total: number, docs: { docUrl: string; progress: number }[]) => void,
    abortController?: AbortController,
  ): Promise<void>
  abstract translateDocument(
    doc: IDocument,
    to: string,
    progressCallback?: (docUrl: string, progress: number) => void,
    abortController?: AbortController,
  ): Promise<void>
  abstract closeTranslate(simpleId: string): Promise<void>
  abstract dispose(): Promise<void>
  abstract preprocessDocument(doc: IDocument): Promise<void>
  abstract matchesCurrentOptions(doc: IDocument, to: string): Promise<boolean>
  abstract applyCachedTranslation(doc: IDocument, to: string): Promise<boolean>
  prepareForDocumentLoad(): void {}

  listVisibleDocuments(): IDocument[] {
    return []
  }

  protected translateCache = new Map<string, TextTranslateResult>()
  private translationHintInflight = new Map<string, Promise<string>>()
  private translationHintWaiters = new Map<string, TranslationHintWaiter[]>()

  constructor(
    protected readonly reader: Reader,
    protected readonly getPrefs: () => FulltextTranslatePrefs,
    protected readonly runtime: FulltextTranslateRuntimeDeps,
  ) {}

  protected getSimpleId = (): string => getSimpleId(this.reader)

  protected getTranslateOptions = (): TranslateOptions => {
    const prefs = this.getPrefs()
    return {
      quality: prefs.quality,
      type: prefs.type,
    }
  }

  /** Fill the current AI model before a cache key is built. Microsoft omits model fields. */
  protected resolveTranslateOptions = async (options?: TranslateOptions): Promise<TranslateOptions> => {
    const resolved: TranslateOptions = { ...(options ?? this.getTranslateOptions()) }
    if ((resolved.type ?? '').toLowerCase() !== AiPlatformName) {
      delete resolved.platformId
      delete resolved.model
      return resolved
    }
    if (!resolved.platformId || !resolved.model) {
      const { account, storage, locale, events } = this.runtime
      const inuse = await useModelProvider({ kv: storage.kv, account, locale }, events).getInuseModel()
      if (!resolved.platformId) {
        resolved.platformId = inuse.platformId
      }
      if (!resolved.model) {
        resolved.model = inuse.model
      }
    }
    return resolved
  }

  protected getGlossaryTranslateOptions = async (
    simpleId: string,
    to: string,
  ): Promise<Pick<TranslateOptions, 'translationGlossary'>> => {
    const block = formatGlossaryPromptBlock(await loadBookGlossary(this.runtime, simpleId, to))
    return block ? { translationGlossary: block } : {}
  }

  protected withLockedGlossary = async (
    simpleId: string,
    to: string,
    result: TextTranslateResult,
  ): Promise<TextTranslateResult> =>
    applyGlossaryToTextTranslateResult(result, await loadBookGlossary(this.runtime, simpleId, to))

  protected withLockedGlossaryToc = async (
    simpleId: string,
    to: string,
    segments: TextTranslateSegment[],
  ): Promise<TextTranslateSegment[]> => {
    const glossary = await loadBookGlossary(this.runtime, simpleId, to)
    return segments.map((segment) => ({
      ...segment,
      translatedText: applyLockedGlossary(segment.translatedText, glossary),
    }))
  }

  async ensureGlossaryExtracted(
    simpleId: string,
    to: string,
    abortController?: AbortController,
  ): Promise<void> {
    const { apiClient, account, aiQuota, storage, locale, events, httpClient } = this.runtime
    await extractBookGlossary(
      { apiClient, account, aiQuota, storage, locale, events, httpClient, owner: this.runtime.owner },
      this.reader,
      simpleId,
      to,
      abortController,
    )
  }

  async applyLockedGlossaryToOpenDocuments(): Promise<void> {
    const simpleId = this.getSimpleId()
    const to = this.getPrefs().targetLanguage?.trim() ?? ''
    if (!simpleId || !to) {
      return
    }
    try {
      const nav = await this.reader.getFileParser().getNav()
      const flat = this.flattenNavPoints(nav.navPoints ?? [])
      const cached = await loadCachedTocPayload(
        this.runtime,
        buildTocCacheKey(simpleId, to, await this.resolveTranslateOptions()),
      )
      if (cached) {
        this.applyTocTranslationsToNavPoints(flat, await this.withLockedGlossaryToc(simpleId, to, cached))
      }
    } catch {
      // TOC refresh is optional when applying a lock.
    }
    this.reader.events.emit(FULLTEXT_TOC_TRANSLATE_CHANGE)
    this.reader.events.emit(FULLTEXT_GLOSSARY_CHANGE)
  }

  protected clearTranslateCache = (): void => {
    this.translateCache.clear()
    this.translationHintInflight.clear()
    this.translationHintWaiters.clear()
  }

  async getTranslationHint(
    simpleId: string,
    to: string,
    platformId?: string,
    model?: string,
    abortController?: AbortController,
  ): Promise<string> {
    throwIfTranslateAborted(abortController)
    const key = `${simpleId}:${to}`
    const inflight = this.translationHintInflight.get(key)
    if (inflight) {
      return new Promise<string>((resolve, reject) => {
        this.enqueueTranslationHintWaiter(key, resolve, reject)
      })
    }

    const leader = this.runTranslationHintOnce(simpleId, to, platformId, model, abortController)
      .then((result) => {
        this.settleTranslationHintWaiters(key, result)
        return result
      })
      .catch((e) => {
        this.rejectTranslationHintWaiters(key, e)
        throw e
      })
      .finally(() => {
        this.translationHintInflight.delete(key)
        this.translationHintWaiters.delete(key)
      })

    this.translationHintInflight.set(key, leader)
    return leader
  }

  private enqueueTranslationHintWaiter = (
    key: string,
    resolve: (hint: string) => void,
    reject: (reason: unknown) => void,
  ) => {
    let waiters = this.translationHintWaiters.get(key)
    if (!waiters) {
      waiters = []
      this.translationHintWaiters.set(key, waiters)
    }
    waiters.push({ resolve, reject })
  }

  private settleTranslationHintWaiters = (key: string, result: string) => {
    for (const waiter of this.translationHintWaiters.get(key) ?? []) {
      waiter.resolve(result)
    }
  }

  private rejectTranslationHintWaiters = (key: string, reason: unknown) => {
    for (const waiter of this.translationHintWaiters.get(key) ?? []) {
      waiter.reject(reason)
    }
  }

  private async runTranslationHintOnce(
    simpleId: string,
    to: string,
    platformId?: string,
    model?: string,
    abortController?: AbortController,
  ): Promise<string> {
    throwIfTranslateAborted(abortController)
    const cached = await loadTranslationHint(this.runtime, simpleId, to)
    if (cached) {
      return cached
    }

    const builder = await getTextBuilder(this.reader.getFileParser(), {
      simpleId: this.reader.context?.id,
    })
    const spines = await builder.getSpineTexts()
    const joinedBook = spines
      .map((item) => (item.text ?? '').trim())
      .filter(Boolean)
      .join('\n')
    if (!joinedBook) {
      return ''
    }

    const headSample = cutString(joinedBook, BOOK_SAMPLE_HEAD_TAIL, '')
    const totalBookBytes = getByteLength(joinedBook)
    const tailSample =
      totalBookBytes > BOOK_SAMPLE_HEAD_TAIL * 2 ? cutStringTail(joinedBook, BOOK_SAMPLE_HEAD_TAIL) : ''
    if (!headSample.trim() && !tailSample.trim()) {
      return ''
    }

    const edgeTranslator = await translatorFor(this.runtime, EdgeMTPlatformName)
    const targetLang = await edgeTranslator.getLanguage(to)
    const { apiClient, account, aiQuota, storage, locale, events } = this.runtime
    const client = useLlmClient({ apiClient, account, aiQuota, kv: storage.kv, locale }, events)
    let resolvedPlatformId = platformId ?? ''
    let resolvedModel = model ?? ''
    if (!resolvedPlatformId || !resolvedModel) {
      const inuse = await useModelProvider({ kv: storage.kv, account, locale }, events).getInuseModel()
      resolvedPlatformId = inuse.platformId
      resolvedModel = inuse.model
    }

    const excerpt = [
      '[Opening Excerpt]',
      headSample.trim(),
      tailSample.trim() ? `\n[Closing Excerpt]\n${tailSample.trim()}` : '',
    ].join('\n')
    const prompt = [
      'You analyze book excerpts to produce a compact translation brief for machine translation.',
      'The translator will receive many small, independent text segments (not full chapters). Your brief must guide consistent style across all segments.',
      '',
      '### Excerpts (analyze only — do NOT translate)',
      excerpt,
      '',
      `Target language: ${targetLang.title} (${targetLang.code})`,
      '',
      '### Tasks',
      '1. Detect the source language of the excerpts.',
      '2. Infer genre and register (e.g., literary fiction, academic, dialogue-heavy, popular science).',
      '3. Write actionable translation principles the translator must follow for the entire book.',
      '',
      '### Requirements for principles',
      `- Write principles in ${targetLang.title} (${targetLang.code}).`,
      '- Max ~300 words or ~500 Chinese characters.',
      '- Use short numbered rules, not a plot summary.',
      '- Cover when evident: tone/register, dialogue punctuation and speaker continuity, proper names (transliterate vs translate), terminology, culture-specific terms, narrative POV/tense.',
      '- Do NOT include synopsis unless one short sentence is needed for tone.',
      '- Do NOT instruct the translator to add notes, footnotes, or parenthetical explanations in output.',
      '',
      'Return JSON only. Do not wrap in markdown code fences.',
      'Output format:',
      '{"sourceLanguage":"...","genre":"...","principles":"1. ...\\n2. ..."}',
    ].join('\n')

    const quality = this.getPrefs().quality ?? 'low'
    const aiResult = await client.complete({
      taskId: getRandomId(true),
      platformId: resolvedPlatformId,
      model: resolvedModel,
      purpose: 'translate',
      quality,
      responseLanguage: to,
      signal: abortController?.signal,
      messages: [
        {
          role: 'system',
          content:
            'You are a professional translation editor. Output pure JSON only with sourceLanguage, genre, and principles fields.',
        },
        { role: 'user', content: prompt },
      ],
      body: {
        stream: false,
        response_format: { type: 'json_object' },
        ...(quality === 'high' ? {} : { enable_thinking: false }),
      },
    })
    if (!aiResult?.success || !aiResult.content?.trim()) {
      return ''
    }
    const translationHint = this.extractTranslationHintText(this.tryParseHintJson(aiResult.content))
    if (translationHint) {
      await saveTranslationHint(this.runtime, simpleId, to, translationHint)
    }
    return translationHint
  }

  protected extractTranslationHintText = (parsed: HintJson | null): string => {
    if (!parsed) {
      return ''
    }
    const principles = parsed.principles?.trim()
    if (principles) {
      const parts: string[] = []
      const sourceLanguage = parsed.sourceLanguage?.trim()
      const genre = parsed.genre?.trim()
      if (sourceLanguage) {
        parts.push(`Source language: ${sourceLanguage}`)
      }
      if (genre) {
        parts.push(`Genre: ${genre}`)
      }
      parts.push(principles)
      return parts.join('\n')
    }
    return parsed.hint?.trim() ?? ''
  }

  protected tryParseHintJson = (content: string): HintJson | null => {
    let jsonStr = content?.trim() ?? ''
    if (!jsonStr) {
      return null
    }
    const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/)
    if (codeBlockMatch) {
      jsonStr = codeBlockMatch[1].trim()
    }
    try {
      return JSON.parse(jsonStr) as HintJson
    } catch {
      return null
    }
  }

  protected async getCachedTranslationResult(
    simpleId: string,
    docUrl: string,
    to: string,
    options: TranslateOptions,
  ): Promise<TextTranslateResult | null> {
    const key = buildFulltextCacheKey(simpleId, docUrl, to, options)
    const fromMemory = this.translateCache.get(key)
    if (fromMemory && fromMemory.segments) {
      return fromMemory
    }
    const fromDisk = await loadCachedTranslationResult(this.runtime, key)
    if (fromDisk) {
      this.translateCache.set(key, fromDisk)
    }
    return fromDisk
  }

  protected async getTranslatedResult(
    simpleId: string,
    docUrl: string,
    texts: string[],
    to: string,
    progressCallback?: TextTranslateDocProgressCallback,
    options?: TranslateOptions,
    abortController?: AbortController,
  ): Promise<TextTranslateResult> {
    throwIfTranslateAborted(abortController)
    const maxPercentage = 0.99999999
    const currentOptions = await this.resolveTranslateOptions(options ?? this.getTranslateOptions())
    const cached = await this.getCachedTranslationResult(simpleId, docUrl, to, currentOptions)
    if (cached && cached.segments.length === texts.length) {
      progressCallback?.(docUrl, maxPercentage)
      return await this.withLockedGlossary(simpleId, to, cached)
    }

    const key = buildFulltextCacheKey(simpleId, docUrl, to, currentOptions)
    const result: TextTranslateResult = {
      simpleId: simpleId,
      docUrl,
      to,
      model: currentOptions.model ?? '',
      platformId: currentOptions.platformId ?? '',
      type: currentOptions.type,
      segments: [],
    }
    const blockParagraphs: BlockTranslateItem[] = texts.map((text) => ({
      text:
        formatText(text.trim() ?? '', {
          removeConsecutiveBlankLine: true,
          combineLines: true,
          convertLFToWhitespace: true,
          removeCJWhitespace: true,
          removeConsecutiveWhitespaceCharacters: true,
        })?.trim() ?? '',
    }))
    if (blockParagraphs.length === 0) {
      progressCallback?.(docUrl, maxPercentage)
      this.translateCache.set(key, result)
      return result
    }

    let translationHint: string | undefined
    if (currentOptions.type?.toLowerCase() === AiPlatformName) {
      throwIfTranslateAborted(abortController)
      const { account, storage, locale, events } = this.runtime
      const inuse = await useModelProvider({ kv: storage.kv, account, locale }, events).getInuseModel()
      translationHint = await this.getTranslationHint(
        simpleId,
        to,
        currentOptions.platformId ?? inuse.platformId,
        currentOptions.model ?? inuse.model,
        abortController,
      )
      translationHint = await appendReadingBackground(this.runtime, simpleId, translationHint)
    }

    throwIfTranslateAborted(abortController)
    const groups =
      currentOptions.type === EdgeMTPlatformName
        ? this.groupBlockParagraphsByCharBudget(blockParagraphs, EDGE_TRANSLATE_CHUNK_BYTE_LIMIT)
        : await this.groupBlockParagraphsByAi(blockParagraphs, currentOptions, abortController)
    const translator = await translatorFor(this.runtime, 
      currentOptions.type === EdgeMTPlatformName ? EdgeMTPlatformName : AiPlatformName,
    )
    const translateOpts: TranslateOptions = {
      ...currentOptions,
      translationHint,
      max_completion_tokens: currentOptions.max_completion_tokens ?? 16000,
      ...(await this.getGlossaryTranslateOptions(simpleId, to)),
    }

    const groupBaseIndices: number[] = []
    let cum = 0
    for (const group of groups) {
      groupBaseIndices.push(cum)
      cum += group.length
    }

    const totalLineCount = blockParagraphs.length
    const translatedByIndex = new Map<number, string>()
    const reportLineProgress = () => {
      const translated = translatedByIndex.size
      const total = totalLineCount
      const p = total > 0 ? translated / total : 1
      progressCallback?.(docUrl, p >= 1 ? maxPercentage : p, { translated, total })
    }
    reportLineProgress()

    const groupJobs = groups.map((group, index) => ({
      group,
      baseIndex: groupBaseIndices[index],
    }))
    await this.mapWithConcurrencyLimit(groupJobs, TRANSLATE_GROUP_CONCURRENCY, async ({ group, baseIndex }) => {
      throwIfTranslateAborted(abortController)
      const translated = await this.translateOneGroupWithRetries(
        to,
        group,
        translator,
        translateOpts,
        abortController,
      )
      for (let i = 0; i < translated.outputs.length; i++) {
        const globalIndex = baseIndex + i
        const value = translated.outputs[i]?.translatedContent?.trim() ?? ''
        if (value) {
          translatedByIndex.set(globalIndex, value)
        }
      }
      reportLineProgress()
      if (!result.platformId && translated.platformId) {
        result.platformId = translated.platformId
        result.model = translated.model
        result.type = translated.type ?? currentOptions.type
      }
    })

    const segments: TextTranslateSegment[] = []
    for (let i = 0; i < totalLineCount; i++) {
      segments.push({
        key: String(i),
        translatedText: translatedByIndex.get(i) ?? '',
      })
    }
    result.segments = segments
    throwIfTranslateAborted(abortController)
    this.translateCache.set(key, result)
    await saveCachedTranslationResult(this.runtime, key, result, simpleId)
    progressCallback?.(docUrl, maxPercentage)
    return await this.withLockedGlossary(simpleId, to, result)
  }

  async translateTableOfContents(
    simpleId: string,
    to: string,
    abortController?: AbortController,
  ): Promise<void> {
    throwIfTranslateAborted(abortController)
    let options = this.getTranslateOptions()
    if (!options.type) {
      options = { ...options, type: EdgeMTPlatformName }
    }
    options = await this.resolveTranslateOptions(options)
    const nav = await this.reader.getFileParser().getNav()
    const flat = this.flattenNavPoints(nav.navPoints ?? [])
    const titled = flat.filter((item) => (item.title?.trim() ?? '') !== '')
    if (titled.length === 0) {
      return
    }

    const key = buildTocCacheKey(simpleId, to, options)
    const cached = await loadCachedTocPayload(this.runtime, key)
    if (cached) {
      this.applyTocTranslationsToNavPoints(flat, await this.withLockedGlossaryToc(simpleId, to, cached))
      this.reader.events.emit(FULLTEXT_TOC_TRANSLATE_CHANGE)
      return
    }

    let translationHint: string | undefined
    if (options.type?.toLowerCase() === AiPlatformName) {
      throwIfTranslateAborted(abortController)
      const { account, storage, locale, events } = this.runtime
      const inuse = await useModelProvider({ kv: storage.kv, account, locale }, events).getInuseModel()
      translationHint = await this.getTranslationHint(
        simpleId,
        to,
        options.platformId ?? inuse.platformId,
        options.model ?? inuse.model,
        abortController,
      )
      translationHint = await appendReadingBackground(this.runtime, simpleId, translationHint)
    }

    const blockParagraphs: BlockTranslateItem[] = titled.map((item) => ({
      text: formatText(item.title.trim(), {
        removeConsecutiveBlankLine: true,
        combineLines: true,
        convertLFToWhitespace: true,
        removeCJWhitespace: true,
        removeConsecutiveWhitespaceCharacters: true,
      }),
    }))
    throwIfTranslateAborted(abortController)
    const groups = this.groupBlockParagraphsByCharBudget(
      blockParagraphs,
      options.type === EdgeMTPlatformName ? EDGE_TRANSLATE_CHUNK_BYTE_LIMIT : TRANSLATE_CHUNK_BYTE_LIMIT,
    )
    const translateOpts: TranslateOptions = {
      ...options,
      translationHint,
      max_completion_tokens: options.max_completion_tokens ?? 16000,
      ...(await this.getGlossaryTranslateOptions(simpleId, to)),
    }

    const groupBaseIndices: number[] = []
    let cum = 0
    for (const group of groups) {
      groupBaseIndices.push(cum)
      cum += group.length
    }
    const batchResults = await this.translateTocGroups(to, groups, translateOpts, abortController)
    const segments: TextTranslateSegment[] = []
    for (let g = 0; g < groups.length; g++) {
      const translated = batchResults[g]
      const group = groups[g]
      const totalIndex = groupBaseIndices[g]
      for (let i = 0; i < group.length; i++) {
        const navPoint = titled[totalIndex + i]
        const title = translated.outputs[i]?.translatedContent?.trim() ?? ''
        if (title) {
          navPoint.translatedTitle = title
          segments.push({ key: navPoint.key, translatedText: title })
        }
      }
    }
    throwIfTranslateAborted(abortController)
    await saveCachedTocPayload(this.runtime, key, segments, simpleId, to, options)
    this.applyTocTranslationsToNavPoints(flat, await this.withLockedGlossaryToc(simpleId, to, segments))
    this.reader.events.emit(FULLTEXT_TOC_TRANSLATE_CHANGE)
  }

  protected flattenNavPoints = (navPoints: NavPoint[], acc: NavPoint[] = []): NavPoint[] => {
    for (const item of navPoints) {
      acc.push(item)
      if (item.children?.length) {
        this.flattenNavPoints(item.children, acc)
      }
    }
    return acc
  }

  protected applyTocTranslationsToNavPoints = (flat: NavPoint[], segments: TextTranslateSegment[]): void => {
    if (!segments?.length) {
      return
    }
    const map = new Map(segments.map((segment) => [segment.key, segment.translatedText]))
    for (const item of flat) {
      const translated = map.get(item.key)
      if (translated) {
        item.translatedTitle = translated
      }
    }
  }

  protected async translateTocGroups(
    to: string,
    groups: BlockTranslateItem[][],
    translateOpts: TranslateOptions,
    abortController?: AbortController,
  ): Promise<TranslateResult[]> {
    const translator = await translatorFor(this.runtime, 
      translateOpts.type === EdgeMTPlatformName ? EdgeMTPlatformName : AiPlatformName,
    )
    const batchResults: TranslateResult[] = []
    for (const group of groups) {
      throwIfTranslateAborted(abortController)
      batchResults.push(await this.translateOneGroupWithRetries(to, group, translator, translateOpts, abortController))
    }
    return batchResults
  }

  protected async groupBlockParagraphsByAi(
    items: BlockTranslateItem[],
    options?: TranslateOptions,
    abortController?: AbortController,
  ): Promise<BlockTranslateItem[][]> {
    if (items.length === 0) {
      return []
    }
    if (options?.type === EdgeMTPlatformName) {
      return this.groupBlockParagraphsByCharBudget(items, EDGE_TRANSLATE_CHUNK_BYTE_LIMIT)
    }
    if (items.length === 1) {
      return [items]
    }
    const totalBytes = items.reduce((sum, item) => sum + getByteLength(item.text), 0)
    if (totalBytes < TRANSLATE_CHUNK_BYTE_LIMIT) {
      return [items]
    }
    const batches = this.splitItemsForAiGroupingBatches(items)
    const allGroups: BlockTranslateItem[][] = []
    for (const batch of batches) {
      if (batch.items.length === 1) {
        allGroups.push(batch.items)
        continue
      }
      try {
        const ranges = await this.requestAiGroupingForBatch(batch.items, options, abortController)
        if (this.validateAiGroupRanges(ranges, batch.items.length)) {
          allGroups.push(...this.rangesToBlockGroups(batch.items, ranges))
        } else {
          allGroups.push(
            ...this.groupBlockParagraphsByCharLength(batch.items, AI_TRANSLATE_GROUP_FALLBACK_CHAR_LENGTH),
          )
        }
      } catch (error) {
        if (isTranslateAbortError(error) || isAiAccessDeniedError(error)) {
          abortController?.abort()
          throw error
        }
        allGroups.push(
          ...this.groupBlockParagraphsByCharLength(batch.items, AI_TRANSLATE_GROUP_FALLBACK_CHAR_LENGTH),
        )
      }
    }
    return allGroups
  }

  protected splitItemsForAiGroupingBatches = (items: BlockTranslateItem[]): { items: BlockTranslateItem[] }[] => {
    const batches: { items: BlockTranslateItem[] }[] = []
    let current: BlockTranslateItem[] = []
    for (const item of items) {
      const testBatch = [...current, item]
      const payload = JSON.stringify({
        items: testBatch.map((entry, idx) => ({ id: idx, text: entry.text })),
      })
      if (current.length > 0 && getByteLength(payload) > AI_GROUPING_BATCH_BYTE_LIMIT) {
        batches.push({ items: current })
        current = [item]
      } else {
        current.push(item)
      }
    }
    if (current.length > 0) {
      batches.push({ items: current })
    }
    return batches
  }

  protected validateAiGroupRanges = (ranges: AiTranslateGroupRange[], itemCount: number): boolean => {
    if (!ranges?.length || itemCount <= 0) {
      return false
    }
    const sorted = [...ranges].sort((a, b) => a.start - b.start)
    let expected = 0
    for (const group of sorted) {
      const start = Number(group.start)
      const end = Number(group.end)
      if (!Number.isFinite(start) || !Number.isFinite(end)) {
        return false
      }
      if (start !== expected || end < start || end >= itemCount) {
        return false
      }
      expected = end + 1
    }
    return expected === itemCount
  }

  protected rangesToBlockGroups = (
    items: BlockTranslateItem[],
    ranges: AiTranslateGroupRange[],
  ): BlockTranslateItem[][] => ranges.map(({ start, end }) => items.slice(start, end + 1))

  protected tryParseGroupJson = (content: string): AiTranslateGroupResponse | null => {
    let jsonStr = content?.trim() ?? ''
    if (!jsonStr) {
      return null
    }
    const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/)
    if (codeBlockMatch) {
      jsonStr = codeBlockMatch[1].trim()
    }
    try {
      return JSON.parse(jsonStr) as AiTranslateGroupResponse
    } catch {
      return null
    }
  }

  protected async requestAiGroupingForBatch(
    batchItems: BlockTranslateItem[],
    options?: TranslateOptions,
    abortController?: AbortController,
  ): Promise<AiTranslateGroupRange[]> {
    throwIfTranslateAborted(abortController)
    const inputJson = JSON.stringify({
      items: batchItems.map((item, index) => ({ id: index, text: item.text })),
    })
    const prompt = [
      'You are a text segmentation assistant for machine translation. Given an array of text segments (each with id and text), group adjacent segments that should be translated together to preserve meaning continuity—especially dialogue, quoted speech, and paragraphs belonging to the same scene or speaker turn.',
      '### Rules (CRITICAL)',
      '1. Each group must use contiguous segment ids (inclusive start and end).',
      '2. Every segment id from 0 to N-1 must appear in exactly one group.',
      '3. Prefer keeping dialogue exchanges and related paragraphs together. Merge aggressively—do NOT over-split into many tiny groups.',
      `4. Each group's combined estimated token count (NOT character count) should stay around ${AI_TRANSLATE_GROUP_MAX_TOKEN_COUNT} tokens when possible; you may slightly exceed this only when splitting would break semantic continuity. Use fewer, larger groups rather than many small ones.`,
      '5. Output JSON only. Do not wrap in markdown.',
      '### Output format',
      '{"groups":[{"start":0,"end":5},{"start":6,"end":10}]}',
      '### Segments to group',
      inputJson,
    ].join('\n')

    const { apiClient, account, aiQuota, storage, locale, events } = this.runtime
    let platformId = options?.platformId ?? ''
    let modelName = options?.model ?? ''
    if (!platformId || !modelName) {
      const inuse = await useModelProvider({ kv: storage.kv, account, locale }, events).getInuseModel()
      platformId = inuse.platformId
      modelName = inuse.model
    }
    const aiResult = await useLlmClient(
      { apiClient, account, aiQuota, kv: storage.kv, locale },
      events,
    ).complete({
      taskId: getRandomId(true),
      platformId,
      model: modelName,
      purpose: 'preprocess-translate',
      quality: 'low',
      signal: abortController?.signal,
      messages: [
        { role: 'system', content: 'You are a specialized JSON grouping API. Output pure JSON only.' },
        { role: 'user', content: prompt },
      ],
      body: {
        stream: false,
        max_completion_tokens: 2000,
        response_format: { type: 'json_object' },
        enable_thinking: false,
      },
    })
    if (!aiResult?.success || !aiResult.content?.trim()) {
      throw new Error('AI grouping failed')
    }
    const parsed = this.tryParseGroupJson(aiResult.content)
    if (!parsed?.groups?.length) {
      throw new Error('Failed to parse AI grouping response')
    }
    return parsed.groups
  }

  protected groupBlockParagraphsByCharLength = (
    items: BlockTranslateItem[],
    maxCharLength: number,
  ): BlockTranslateItem[][] => {
    const groups: BlockTranslateItem[][] = []
    let current: BlockTranslateItem[] = []
    let currentLength = 0
    for (const item of items) {
      const charLength = item.text.length
      if (current.length > 0 && currentLength + charLength > maxCharLength) {
        groups.push(current)
        current = []
        currentLength = 0
      }
      current.push(item)
      currentLength += charLength
    }
    if (current.length > 0) {
      groups.push(current)
    }
    return groups
  }

  protected groupBlockParagraphsByCharBudget = (
    items: BlockTranslateItem[],
    maxByteLength: number,
  ): BlockTranslateItem[][] => {
    const groups: BlockTranslateItem[][] = []
    let current: BlockTranslateItem[] = []
    let currentBytes = 0
    for (const item of items) {
      const byteLength = getByteLength(item.text)
      if (current.length > 0 && currentBytes + byteLength > maxByteLength) {
        groups.push(current)
        current = []
        currentBytes = 0
      }
      current.push(item)
      currentBytes += byteLength
    }
    if (current.length > 0) {
      groups.push(current)
    }
    return groups
  }

  protected async mapWithConcurrencyLimit<T, R>(
    items: T[],
    limit: number,
    mapper: (item: T) => Promise<R>,
  ): Promise<R[]> {
    if (items.length === 0) {
      return []
    }
    const results: R[] = new Array(items.length)
    let nextIndex = 0
    const workerCount = Math.min(Math.max(1, limit), items.length)
    const worker = async () => {
      while (true) {
        const i = nextIndex++
        if (i >= items.length) {
          break
        }
        results[i] = await mapper(items[i])
      }
    }
    await Promise.all(Array.from({ length: workerCount }, () => worker()))
    return results
  }

  protected waitTranslateRetry = (ms: number, abortController?: AbortController): Promise<void> => {
    throwIfTranslateAborted(abortController)
    const signal = abortController?.signal
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        const err = new Error('Aborted')
        err.name = 'AbortError'
        reject(err)
        return
      }
      const tid = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }, ms)
      const onAbort = () => {
        clearTimeout(tid)
        const err = new Error('Aborted')
        err.name = 'AbortError'
        reject(err)
      }
      signal?.addEventListener('abort', onAbort, { once: true })
    })
  }

  protected async translateOneGroupWithRetries(
    to: string,
    group: BlockTranslateItem[],
    translator: ITranslator,
    translateOptions: TranslateOptions,
    abortController?: AbortController,
  ): Promise<TranslateResult> {
    throwIfTranslateAborted(abortController)
    const key = computeUniqueId(
      `${to}-${group.map((item) => item.text).join('-')}-${serializeTranslateOptionsForCacheKey(translateOptions)}`,
    )
    const fileName = `translate-group-${key}.json`
    const groupTexts = group.map((item) => item.text)
    const cached = await loadCachedGroupResult<TranslateResult>(this.runtime, fileName)
    if (cached && validateTranslateResult(cached)) {
      return cached
    }

    let lastError: Error | undefined
    for (let attempt = 0; attempt < TRANSLATE_BATCH_MAX_ATTEMPTS; attempt++) {
      try {
        if (attempt > 0) {
          await this.waitTranslateRetry(TRANSLATE_BATCH_RETRY_DELAY_MS, abortController)
          throwIfTranslateAborted(abortController)
        }
        const translateResult = await translator.translate(
          to,
          groupTexts,
          translateOptions,
          undefined,
          abortController,
        )
        if (!translateResult.outputs?.length) {
          throw new Error('Translation failed')
        }
        if (translateResult.outputs.length !== groupTexts.length) {
          throw new Error(
            `Translation segment count mismatch: expected ${groupTexts.length}, got ${translateResult.outputs.length}`,
          )
        }
        if (validateTranslateResult(translateResult)) {
          await saveCachedGroupResult(this.runtime, fileName, translateResult)
        }
        return translateResult
      } catch (e) {
        if (isTranslateAbortError(e)) {
          throw e
        }
        if (isAiAccessDeniedError(e)) {
          abortController?.abort()
          throw e
        }
        lastError = e instanceof Error ? e : new Error(String(e))
      }
    }
    throw lastError ?? new Error('Translation failed')
  }
}

export type { BlockTranslateItem }
