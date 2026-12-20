import {
  ElementMtInitialNumberName,
  MTTAG,
  STTAG,
  type IDocument,
  type Reader,
} from '@foxycape/core/kernal'
import { compareTagName } from '@foxycape/core/kernal/html/finder'
import { injectCssContent, removeElement } from '@foxycape/core/kernal/html/injector'
import { wrapFloatingTextNodes } from '@foxycape/core/kernal/html/manipulator'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { removeAll } from '@foxycape/core/kernal/common/array'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { asHtmlFileParser } from '@foxycape/core/mediaTypes/html/fileParser/IHtmlFileParser'
import { HtmlSettings } from '@foxycape/core/mediaTypes/html/HtmlSettings'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { isReaderThemeDark } from '@/theme/theme-catalog'
import {
  AiPlatformName,
  EdgeMTPlatformName,
  serializeTranslateOptionsForCacheKey,
  throwIfTranslateAborted,
  type TranslateOptions,
} from '@/services/translator/ITranslator'
import { BaseTextTranslator, type FulltextTranslateRuntimeDeps } from '@/fulltext-translate/BaseTextTranslator'
import { applyGlossaryToDomTree, loadBookGlossary } from '@/fulltext-translate/glossary'
import {
  compareTranslateDocPriority,
  rankTranslateDocument,
  shouldPreemptTranslateJob,
  type TranslateDocPriority,
} from '@/fulltext-translate/translateDocumentPriority'
import {
  getInsertAfterElementForTranslate,
  getLines,
  sanitizeTranslateAnchorArtifacts,
  type TextLine,
} from './innerText'
import { getInitialIndex, resolveIndexedAnchor } from './indexedAnchor'
import { encodeLineMarkup, fillMtElement } from './inlineMarkup'
import {
  DEFAULT_TRANSLATION_STYLE_LEVEL,
  FULLTEXT_TOC_TRANSLATE_CHANGE,
  type FulltextTranslatePrefs,
  type TextTranslateDocProgressCallback,
  type TextTranslateOptions,
  type TextTranslateProgressCallback,
  type TextTranslateResult,
  type TextTranslateSegmentCounts,
  type TranslationStyleLevel,
} from '@/fulltext-translate/types'

const FULLTEXT_TO_ATTR = 'data-fulltext-to'
const FULLTEXT_TYPE_ATTR = 'data-fulltext-type'
const FULLTEXT_QUALITY_ATTR = 'data-fulltext-quality'
const FULLTEXT_PLATFORM_ATTR = 'data-fulltext-platform'
const FULLTEXT_MODEL_ATTR = 'data-fulltext-model'
const TRANSLATION_STYLE_CLASS = 'keepcape-translation-style'
const TRANSLATION_STYLE_CSS_ID = 'translation-style'
const LEGACY_TRANSLATION_STYLE_IDS = ['translation-background', 'translation-text-opacity'] as const

const TRANSLATION_BACKGROUND_MIX: Record<TranslationStyleLevel, { light: number; dark: number }> = {
  subtle: { light: 3, dark: 6 },
  standard: { light: 5, dark: 10 },
  strong: { light: 9, dark: 16 },
}

type TranslateDocumentJobWaiter = {
  progressCallback?: TextTranslateDocProgressCallback
  resolve: () => void
  reject: (e: unknown) => void
}

type TranslateDocumentJob = {
  doc: IDocument
  docUrl: string
  docKey: string
  enqueuedAt: number
  to: string
  abortController?: AbortController
  waiters: TranslateDocumentJobWaiter[]
}

const isDocumentVisible = (doc: IDocument): boolean => !!doc.getWrapperContainer()?.isVisible

export class HtmlTextTranslator extends BaseTextTranslator {
  private pendingTranslateJobs: TranslateDocumentJob[] = []
  private translateWorkerRunning = false
  private runningTranslateJob: TranslateDocumentJob | null = null
  private runningExecutionAbortController: AbortController | null = null
  private runningJobPreemptRequested = false
  private translateDocResultPromises = new Map<string, Promise<void>>()
  private disposed = false
  private removePreprocess: (() => void) | undefined

  constructor(
    reader: Reader,
    getPrefs: () => FulltextTranslatePrefs,
    runtime: FulltextTranslateRuntimeDeps,
  ) {
    super(reader, getPrefs, runtime)
  }

  private createTranslateAbortError = (): Error => {
    const err = new Error('Aborted')
    err.name = 'AbortError'
    return err
  }

  private cancelAllTranslateJobs = (): void => {
    this.runningJobPreemptRequested = false
    this.runningExecutionAbortController?.abort()
    if (this.runningTranslateJob) {
      this.settleJobError(this.runningTranslateJob, this.createTranslateAbortError())
    }
    for (const job of this.pendingTranslateJobs) {
      this.settleJobError(job, this.createTranslateAbortError())
    }
    this.pendingTranslateJobs.length = 0
    this.translateDocResultPromises.clear()
  }

  private getHtmlRenderer = (): IHtmlRenderer | undefined => {
    const renderer = this.reader.getRenderer()
    return isHtmlRenderer(renderer) ? renderer : undefined
  }

  private setWrapFullTextNode = (enabled: boolean) => {
    const fileParser = this.reader.getFileParser()
    if (!fileParser) {
      return
    }
    asHtmlFileParser(fileParser).options.wrapFullTextNode = enabled
  }

  async closeTranslate(_resourceId: string): Promise<void> {
    const renderer = this.getHtmlRenderer()
    if (!renderer) {
      return
    }
    const docs = renderer.getLoadedDocuments() ?? []
    await this.applyMultiDocumentContentChangePreservingViewport(docs, () => {
      for (const doc of docs) {
        const contentContainer = doc.getContentContainer()
        if (contentContainer) {
          contentContainer.querySelectorAll(MTTAG).forEach((el) => el.remove())
          this.setContainerTranslationStamp(contentContainer, '')
          this.resetDocumentSettings(contentContainer.ownerDocument, this.getPrefs())
        }
      }
    })
    for (const doc of docs) {
      try {
        const virtualContentContainer = await doc.getVirtualContentContainer()
        if (virtualContentContainer) {
          virtualContentContainer.querySelectorAll(MTTAG).forEach((el) => el.remove())
          this.setContainerTranslationStamp(virtualContentContainer, '')
          this.resetDocumentSettings(virtualContentContainer.ownerDocument, this.getPrefs())
        }
      } catch {
        /* virtual content may be unavailable */
      }
    }
    this.clearTranslateCache()
    this.cancelAllTranslateJobs()
    this.setWrapFullTextNode(false)
    const nav = await this.reader.getFileParser().getNav()
    for (const navPoint of this.flattenNavPoints(nav.navPoints ?? [])) {
      navPoint.translatedTitle = undefined
    }
    this.reader.events.emit(FULLTEXT_TOC_TRANSLATE_CHANGE)
  }

  private hideSourceText = (doc: Document) => {
    injectCssContent(doc, `body ${STTAG}{display:none!important;}`, false, 'hide-source-text')
  }

  private showSourceText = (doc: Document) => {
    removeElement(doc, 'hide-source-text')
  }

  private isDarkTheme = (): boolean => isReaderThemeDark(this.reader.options.themeName ?? '')

  private applyTranslationStyle = (doc: Document, level: TranslationStyleLevel) => {
    const root = doc.documentElement
    root?.classList.remove('keepcape-translation-bg')
    root?.classList.add(TRANSLATION_STYLE_CLASS)
    for (const id of LEGACY_TRANSLATION_STYLE_IDS) {
      removeElement(doc, id)
    }
    const isDark = this.isDarkTheme()
    const mix = TRANSLATION_BACKGROUND_MIX[level]
    const backgroundMix = isDark ? mix.dark : mix.light
    const textColor =
      level === 'subtle' ? 'color-mix(in srgb,currentColor 70%,canvas)' : undefined
    injectCssContent(
      root ?? doc,
      `html.${TRANSLATION_STYLE_CLASS} mt,html.${TRANSLATION_STYLE_CLASS} MT{` +
        `background-color:color-mix(in srgb,currentColor ${backgroundMix}%,transparent)!important;` +
        `padding:6px 8px;` +
        (textColor ? `color:${textColor};` : '') +
        `}`,
      true,
      TRANSLATION_STYLE_CSS_ID,
    )
  }

  private removeTranslationStyle = (doc: Document) => {
    const root = doc.documentElement
    root?.classList.remove(TRANSLATION_STYLE_CLASS)
    root?.classList.remove('keepcape-translation-bg')
    removeElement(doc, TRANSLATION_STYLE_CSS_ID)
    for (const id of LEGACY_TRANSLATION_STYLE_IDS) {
      removeElement(doc, id)
    }
  }

  protected getTextTranslateOptions = (): TextTranslateOptions => {
    const prefs = this.getPrefs()
    return {
      ...this.getTranslateOptions(),
      translationDisplayMode: prefs.translationDisplayMode,
    }
  }

  override async applyLockedGlossaryToOpenDocuments(): Promise<void> {
    const glossary = await loadBookGlossary(this.runtime, this.getSimpleId(), this.getPrefs().targetLanguage?.trim() ?? '')
    const renderer = this.getHtmlRenderer()
    const docs = renderer?.getLoadedDocuments() ?? []
    for (const doc of docs) {
      const contentContainer = doc.getContentContainer()
      if (contentContainer) {
        contentContainer.querySelectorAll(MTTAG).forEach((mt) => applyGlossaryToDomTree(mt, glossary))
      }
      try {
        const virtualContentContainer = await (doc as IHtmlDocument).getVirtualContentContainer()
        virtualContentContainer?.querySelectorAll(MTTAG).forEach((mt) => applyGlossaryToDomTree(mt, glossary))
      } catch {
        /* virtual content may be unavailable */
      }
    }
    await super.applyLockedGlossaryToOpenDocuments()
  }

  async refreshSettings(_resourceId: string, _isThemeChange?: boolean): Promise<void> {
    const renderer = this.getHtmlRenderer()
    if (!renderer) {
      return
    }
    const prefs = this.getPrefs()
    const docs = renderer.getLoadedDocuments() ?? []
    for (const doc of docs) {
      const virtualContentContainer = await doc.getVirtualContentContainer()
      if (virtualContentContainer?.ownerDocument) {
        this.resetDocumentSettings(virtualContentContainer.ownerDocument, prefs)
      }
      const contentContainer = doc.getContentContainer()
      if (contentContainer?.ownerDocument) {
        await this.applyDocumentContentChangePreservingViewport(doc, () => {
          this.resetDocumentSettings(contentContainer.ownerDocument, prefs)
        })
      }
    }
    this.reader.events.emit(FULLTEXT_TOC_TRANSLATE_CHANGE)
  }

  private resetDocumentSettings = (doc: Document, prefs: FulltextTranslatePrefs) => {
    const displayMode = prefs.translationDisplayMode
    if (displayMode === 'internal-comparison') {
      this.showSourceText(doc)
      this.applyTranslationStyle(doc, prefs.translationStyleLevel ?? DEFAULT_TRANSLATION_STYLE_LEVEL)
      return
    }
    if (displayMode === 'only-translation') {
      if (doc.querySelector(MTTAG)) {
        this.hideSourceText(doc)
      } else {
        this.showSourceText(doc)
      }
      this.removeTranslationStyle(doc)
      return
    }
    this.showSourceText(doc)
    this.removeTranslationStyle(doc)
  }

  async translate(
    simpleId: string,
    to: string,
    progressCallback?: TextTranslateProgressCallback,
    abortController?: AbortController,
  ): Promise<void> {
    this.disposed = false
    throwIfTranslateAborted(abortController)
    const renderer = this.getHtmlRenderer()
    if (!renderer) {
      return
    }
    this.setWrapFullTextNode(true)
    const visibleDocuments = renderer.getVisibleDocuments()
    const loadedDocuments = renderer.getLoadedDocuments()
    const translationQueue: IDocument[] = []
    const queuedUrls = new Set<string>()
    const enqueueDoc = (doc: IDocument) => {
      if (!doc?.url || queuedUrls.has(doc.url)) {
        return
      }
      queuedUrls.add(doc.url)
      translationQueue.push(doc)
    }
    for (const doc of visibleDocuments) {
      enqueueDoc(doc)
    }
    for (const doc of loadedDocuments) {
      enqueueDoc(doc)
    }

    const prefs = this.getPrefs()
    const options = await this.resolveTranslateOptions()
    for (const doc of translationQueue) {
      if (this.isDocumentTranslatedWith(doc, to, options)) {
        continue
      }
      const contentContainer = doc.getContentContainer()
      if (contentContainer) {
        await this.applyDocumentContentChangePreservingViewport(doc, () => {
          wrapFloatingTextNodes(contentContainer.ownerDocument, true)
          this.resetDocumentSettings(contentContainer.ownerDocument, prefs)
        })
      }
    }

    const documentTotal = translationQueue.length
    const progressByUrl = new Map<string, number>()
    const countsByUrl = new Map<string, TextTranslateSegmentCounts>()
    for (const doc of translationQueue) {
      progressByUrl.set(doc.url, 0)
    }
    const emitProgress = () => {
      progressCallback?.(
        documentTotal,
        translationQueue.map((doc) => {
          const counts = countsByUrl.get(doc.url)
          return {
            docUrl: doc.url,
            progress: progressByUrl.get(doc.url) ?? 0,
            translated: counts?.translated,
            total: counts?.total,
          }
        }),
      )
    }
    emitProgress()

    const translatePromises = new Map<string, Promise<void>>()
    for (const doc of translationQueue) {
      throwIfTranslateAborted(abortController)
      if (translatePromises.has(doc.url)) {
        continue
      }
      translatePromises.set(
        doc.url,
        this.translateDocument(
          doc,
          to,
          (docUrl, progress, counts) => {
            progressByUrl.set(docUrl, progress)
            if (counts) {
              countsByUrl.set(docUrl, counts)
            }
            emitProgress()
          },
          abortController,
        ),
      )
    }
    await Promise.all(translatePromises.values())
    for (const doc of translationQueue) {
      progressByUrl.set(doc.url, 1)
    }
    emitProgress()
    void simpleId
  }

  async translateDocument(
    doc: IDocument,
    to: string,
    progressCallback?: TextTranslateDocProgressCallback,
    abortController?: AbortController,
  ): Promise<void> {
    throwIfTranslateAborted(abortController)
    if (this.disposed) {
      throw this.createTranslateAbortError()
    }
    const options = await this.resolveTranslateOptions()
    if (this.isDocumentTranslatedWith(doc, to, options)) {
      progressCallback?.(doc.url, 1)
      return
    }
    const docKey = this.getTranslateDocKey(doc.url, to, options)
    const existingResult = this.translateDocResultPromises.get(docKey)
    if (existingResult) {
      const activeJob = this.findActiveJob(docKey)
      if (activeJob) {
        return new Promise<void>((resolve, reject) => {
          activeJob.waiters.push({ progressCallback, resolve, reject })
        })
      }
      await existingResult
      if (this.isDocumentTranslatedWith(doc, to, options)) {
        progressCallback?.(doc.url, 1)
        return
      }
      return this.enqueueTranslateDocumentJob(doc, to, options, progressCallback, abortController)
    }

    const resultPromise = this.enqueueTranslateDocumentJob(
      doc,
      to,
      options,
      progressCallback,
      abortController,
    )
    resultPromise.catch(() => {
      if (this.translateDocResultPromises.get(docKey) === resultPromise) {
        this.translateDocResultPromises.delete(docKey)
      }
    })
    this.translateDocResultPromises.set(docKey, resultPromise)
    return resultPromise
  }

  private getTranslateDocKey = (docUrl: string, to: string, options: TranslateOptions): string =>
    `${docUrl}::${to}::${serializeTranslateOptionsForCacheKey(options)}`

  private setContainerTranslationStamp = (
    container: Element | null | undefined,
    to: string,
    options?: TranslateOptions,
  ) => {
    if (!container) {
      return
    }
    const clearAttr = (name: string) => container.removeAttribute(name)
    if (!to) {
      clearAttr(FULLTEXT_TO_ATTR)
      clearAttr(FULLTEXT_TYPE_ATTR)
      clearAttr(FULLTEXT_QUALITY_ATTR)
      clearAttr(FULLTEXT_PLATFORM_ATTR)
      clearAttr(FULLTEXT_MODEL_ATTR)
      return
    }
    container.setAttribute(FULLTEXT_TO_ATTR, to)
    const type = options?.type ?? ''
    const quality = options?.quality ?? ''
    if (type) {
      container.setAttribute(FULLTEXT_TYPE_ATTR, type)
    } else {
      clearAttr(FULLTEXT_TYPE_ATTR)
    }
    if (quality) {
      container.setAttribute(FULLTEXT_QUALITY_ATTR, quality)
    } else {
      clearAttr(FULLTEXT_QUALITY_ATTR)
    }
    const isAi = type.toLowerCase() === AiPlatformName
    if (isAi && options?.platformId) {
      container.setAttribute(FULLTEXT_PLATFORM_ATTR, options.platformId)
    } else {
      clearAttr(FULLTEXT_PLATFORM_ATTR)
    }
    if (isAi && options?.model) {
      container.setAttribute(FULLTEXT_MODEL_ATTR, options.model)
    } else {
      clearAttr(FULLTEXT_MODEL_ATTR)
    }
  }

  private isContainerTranslatedWith = (
    container: Element | null | undefined,
    to: string,
    options: TranslateOptions,
  ): boolean => {
    if (!container?.querySelector(MTTAG) || container.getAttribute(FULLTEXT_TO_ATTR) !== to) {
      return false
    }
    if ((container.getAttribute(FULLTEXT_TYPE_ATTR) ?? '') !== (options.type ?? '')) {
      return false
    }
    if ((container.getAttribute(FULLTEXT_QUALITY_ATTR) ?? '') !== (options.quality ?? '')) {
      return false
    }
    if ((options.type ?? '').toLowerCase() !== AiPlatformName) {
      return true
    }
    return (
      (container.getAttribute(FULLTEXT_PLATFORM_ATTR) ?? '') === (options.platformId ?? '') &&
      (container.getAttribute(FULLTEXT_MODEL_ATTR) ?? '') === (options.model ?? '')
    )
  }

  private isDocumentTranslatedWith = (doc: IDocument, to: string, options: TranslateOptions): boolean =>
    this.isContainerTranslatedWith(doc.getContentContainer(), to, options)

  private clearContainerTranslation = (container: Element | null | undefined) => {
    if (!container) {
      return
    }
    container.querySelectorAll(MTTAG).forEach((el) => el.remove())
    this.setContainerTranslationStamp(container, '')
  }

  matchesCurrentOptions = async (doc: IDocument, to: string): Promise<boolean> => {
    const options = await this.resolveTranslateOptions()
    return this.isDocumentTranslatedWith(doc, to, options)
  }

  applyCachedTranslation = async (doc: IDocument, to: string): Promise<boolean> => {
    const options = await this.resolveTranslateOptions()
    if (this.isDocumentTranslatedWith(doc, to, options)) {
      return true
    }
    const simpleId = this.getSimpleId()
    const cached = await this.getCachedTranslationResult(simpleId, doc.url, to, options)
    if (!cached) {
      return false
    }
    const prefs = this.getPrefs()
    const translated = await this.withLockedGlossary(simpleId, to, cached)
    const contentContainer = doc.getContentContainer()
    let virtualContentContainer: Element | null = null
    try {
      virtualContentContainer = await (doc as IHtmlDocument).getVirtualContentContainer()
    } catch {
      virtualContentContainer = null
    }
    await this.applyDocumentContentChangePreservingViewport(doc, () => {
      this.hydrateContainerWithCachedTranslation(virtualContentContainer, translated, prefs, to, options)
      this.hydrateContainerWithCachedTranslation(contentContainer, translated, prefs, to, options)
    })
    return true
  }

  private enqueueTranslateDocumentJob = (
    doc: IDocument,
    to: string,
    options: TranslateOptions,
    progressCallback?: TextTranslateDocProgressCallback,
    abortController?: AbortController,
  ): Promise<void> => {
    if (this.disposed) {
      return Promise.reject(this.createTranslateAbortError())
    }
    const docKey = this.getTranslateDocKey(doc.url, to, options)
    return new Promise<void>((resolve, reject) => {
      const waiter: TranslateDocumentJobWaiter = { progressCallback, resolve, reject }
      const activeJob = this.findActiveJob(docKey)
      if (activeJob) {
        activeJob.waiters.push(waiter)
        return
      }
      this.pendingTranslateJobs.push({
        doc,
        docUrl: doc.url,
        docKey,
        enqueuedAt: Date.now(),
        to,
        abortController,
        waiters: [waiter],
      })
      this.preemptRunningJobIfNeeded()
      this.scheduleTranslateWorker()
    })
  }

  private findActiveJob = (docKey: string): TranslateDocumentJob | undefined => {
    if (this.runningTranslateJob?.docKey === docKey) {
      return this.runningTranslateJob
    }
    return this.pendingTranslateJobs.find((job) => job.docKey === docKey)
  }

  private settleJobSuccess = (job: TranslateDocumentJob) => {
    for (const waiter of job.waiters) {
      waiter.resolve()
    }
    job.waiters.length = 0
  }

  private settleJobError = (job: TranslateDocumentJob, error: unknown) => {
    for (const waiter of job.waiters) {
      waiter.reject(error)
    }
    job.waiters.length = 0
  }

  private broadcastJobProgress = (
    job: TranslateDocumentJob,
    docUrl: string,
    progress: number,
    counts?: TextTranslateSegmentCounts,
  ) => {
    for (const waiter of job.waiters) {
      waiter.progressCallback?.(docUrl, progress, counts)
    }
  }

  private resolveVisibleSpan = (): {
    documents: IDocument[]
    firstVisibleIndex: number
    lastVisibleIndex: number
  } => {
    const documents = this.getHtmlRenderer()?.getDocuments() ?? []
    let firstVisibleIndex = -1
    let lastVisibleIndex = -1
    for (let i = 0; i < documents.length; i++) {
      if (!isDocumentVisible(documents[i])) {
        continue
      }
      if (firstVisibleIndex < 0) {
        firstVisibleIndex = i
      }
      lastVisibleIndex = i
    }
    return { documents, firstVisibleIndex, lastVisibleIndex }
  }

  private rankJob = (
    job: TranslateDocumentJob,
    span: { documents: IDocument[]; firstVisibleIndex: number; lastVisibleIndex: number },
  ): TranslateDocPriority =>
    rankTranslateDocument(
      span.documents.indexOf(job.doc),
      span.firstVisibleIndex,
      span.lastVisibleIndex,
    )

  private isLoadedDocument = (doc: IDocument): boolean => doc.getLoadStatus() === 'success'

  private dropUnloadedTranslateJob = (job: TranslateDocumentJob) => {
    this.translateDocResultPromises.delete(job.docKey)
    this.settleJobSuccess(job)
  }

  private preemptRunningJobIfNeeded = (): boolean => {
    const runningJob = this.runningTranslateJob
    if (!runningJob) {
      return false
    }
    const span = this.resolveVisibleSpan()
    const runningRank = this.rankJob(runningJob, span)
    const runningLoaded = this.isLoadedDocument(runningJob.doc)
    const hasHigherTierPending = this.pendingTranslateJobs.some((job) => {
      if (!this.isLoadedDocument(job.doc)) {
        return false
      }
      if (!runningLoaded) {
        return true
      }
      return shouldPreemptTranslateJob(runningRank, this.rankJob(job, span))
    })
    if (!hasHigherTierPending) {
      return false
    }
    this.runningJobPreemptRequested = true
    this.runningExecutionAbortController?.abort()
    return true
  }

  private dequeueHighestPriorityTranslateJob = (): TranslateDocumentJob | undefined => {
    if (this.pendingTranslateJobs.length === 0) {
      return undefined
    }
    const span = this.resolveVisibleSpan()
    let bestIdx = 0
    let bestRank = this.rankJob(this.pendingTranslateJobs[0], span)
    for (let i = 1; i < this.pendingTranslateJobs.length; i++) {
      const job = this.pendingTranslateJobs[i]
      const rank = this.rankJob(job, span)
      const candidate = { ...rank, enqueuedAt: job.enqueuedAt }
      const best = { ...bestRank, enqueuedAt: this.pendingTranslateJobs[bestIdx].enqueuedAt }
      if (compareTranslateDocPriority(candidate, best) < 0) {
        bestIdx = i
        bestRank = rank
      }
    }
    const [job] = this.pendingTranslateJobs.splice(bestIdx, 1)
    return job
  }

  private scheduleTranslateWorker = () => {
    if (this.disposed || this.translateWorkerRunning) {
      return
    }
    this.translateWorkerRunning = true
    void this.runTranslateWorker()
  }

  private async runTranslateWorker() {
    try {
      while (this.pendingTranslateJobs.length > 0 && !this.disposed) {
        const job = this.dequeueHighestPriorityTranslateJob()
        if (!job) {
          break
        }
        if (!this.isLoadedDocument(job.doc)) {
          this.dropUnloadedTranslateJob(job)
          continue
        }
        this.runningTranslateJob = job
        const executionAbortController = new AbortController()
        this.runningExecutionAbortController = executionAbortController
        const onExternalAbort = () => executionAbortController.abort()
        job.abortController?.signal.addEventListener('abort', onExternalAbort, { once: true })
        if (job.abortController?.signal.aborted) {
          executionAbortController.abort()
        }
        try {
          await this.executeTranslateDocument(
            job.doc,
            job.to,
            (docUrl, progress, counts) => this.broadcastJobProgress(job, docUrl, progress, counts),
            executionAbortController,
          )
          this.settleJobSuccess(job)
        } catch (e) {
          if (this.runningJobPreemptRequested) {
            this.runningJobPreemptRequested = false
            if (!this.pendingTranslateJobs.includes(job)) {
              this.pendingTranslateJobs.push(job)
            }
            continue
          }
          this.settleJobError(job, e)
        } finally {
          job.abortController?.signal.removeEventListener('abort', onExternalAbort)
          this.runningTranslateJob = null
          this.runningExecutionAbortController = null
        }
      }
    } finally {
      this.translateWorkerRunning = false
      if (this.pendingTranslateJobs.length > 0 && !this.disposed) {
        this.scheduleTranslateWorker()
      }
    }
  }

  private applyMtTranslationAfterLine = (line: TextLine, translated: string): void => {
    const insertAfterEl = getInsertAfterElementForTranslate(line)
    if (!insertAfterEl?.ownerDocument) {
      return
    }
    sanitizeTranslateAnchorArtifacts(insertAfterEl)
    const ownerDoc = insertAfterEl.ownerDocument
    let cursor: ChildNode | null = insertAfterEl.nextSibling
    while (cursor && cursor.nodeType !== Node.ELEMENT_NODE) {
      cursor = cursor.nextSibling
    }
    const existingMt =
      cursor?.nodeType === Node.ELEMENT_NODE && compareTagName((cursor as Element).tagName, MTTAG)
        ? (cursor as Element)
        : null
    const fence = ownerDoc.body ?? insertAfterEl
    const pairIndex =
      getInitialIndex(resolveIndexedAnchor(insertAfterEl, fence)) ||
      getInitialIndex(insertAfterEl)
    if (existingMt) {
      fillMtElement(existingMt, line, translated)
      if (!existingMt.getAttribute(ElementMtInitialNumberName)?.trim() && pairIndex) {
        existingMt.setAttribute(ElementMtInitialNumberName, pairIndex)
      }
      return
    }
    const mt = ownerDoc.createElement(MTTAG)
    fillMtElement(mt, line, translated)
    mt.setAttribute(ElementMtInitialNumberName, pairIndex)
    insertAfterEl.insertAdjacentElement('afterend', mt)
  }

  private async executeTranslateDocument(
    doc: IDocument,
    to: string,
    progressCallback?: TextTranslateDocProgressCallback,
    abortController?: AbortController,
  ): Promise<void> {
    throwIfTranslateAborted(abortController)
    const simpleId = this.getSimpleId()
    const docUrl = doc.url
    const contentContainer = doc.getContentContainer()
    progressCallback?.(docUrl, 0)
    let options = await this.resolveTranslateOptions()
    if (!options.type) {
      options = await this.resolveTranslateOptions({ ...options, type: EdgeMTPlatformName })
    }
    if (this.isDocumentTranslatedWith(doc, to, options)) {
      progressCallback?.(docUrl, 1)
      return
    }
    const htmlDoc = doc as IHtmlDocument
    const virtualContentContainer = await htmlDoc.getVirtualContentContainer()
    const prefs = this.getPrefs()
    if (prefs.translationDisplayMode === 'internal-comparison') {
      this.applyTranslationStyle(
        virtualContentContainer.ownerDocument,
        prefs.translationStyleLevel ?? DEFAULT_TRANSLATION_STYLE_LEVEL,
      )
    }
    wrapFloatingTextNodes(virtualContentContainer.ownerDocument, true)
    const virtualTextLines = getLines(virtualContentContainer, [MTTAG])
    removeAll(virtualTextLines, (line) => line.text?.trim() === '')

    const result = await this.getTranslatedResult(
      simpleId,
      docUrl,
      virtualTextLines.map((line) => encodeLineMarkup(line).taggedText),
      to,
      progressCallback,
      options,
      abortController,
    )
    if (result.segments.length === 0) {
      progressCallback?.(docUrl, 1)
      return
    }
    if (!contentContainer) {
      progressCallback?.(docUrl, 1)
      return
    }

    const applyAllTranslationsToDom = () => {
      throwIfTranslateAborted(abortController)
      this.hydrateContainerWithCachedTranslation(virtualContentContainer, result, prefs, to, options)
      this.hydrateContainerWithCachedTranslation(contentContainer, result, prefs, to, options)
    }
    await this.applyDocumentContentChangePreservingViewport(doc, applyAllTranslationsToDom)
    progressCallback?.(docUrl, 1)
  }

  listVisibleDocuments = (): IDocument[] => this.getHtmlRenderer()?.getVisibleDocuments() ?? []

  prepareForDocumentLoad = (): void => {
    this.setWrapFullTextNode(true)
    if (this.removePreprocess) {
      return
    }
    const renderer = this.getHtmlRenderer()
    if (!renderer) {
      return
    }
    this.removePreprocess = renderer.addDocumentPreprocess(this.preprocessDocument)
  }

  preprocessDocument = async (doc: IDocument): Promise<void> => {
    const prefs = this.getPrefs()
    if (!prefs.enabled) {
      return
    }
    const to = prefs.targetLanguage?.trim() ?? ''
    if (isNullOrWhiteSpace(to) || to === 'auto') {
      return
    }
    this.setWrapFullTextNode(true)
    const options = await this.resolveTranslateOptions()
    const cachedResult = await this.getCachedTranslationResult(this.getSimpleId(), doc.url, to, options)
    if (!cachedResult) {
      return
    }
    const htmlDoc = doc as IHtmlDocument
    const virtualContentContainer = await htmlDoc.getVirtualContentContainer()
    const translated = await this.withLockedGlossary(this.getSimpleId(), to, cachedResult)
    this.hydrateContainerWithCachedTranslation(virtualContentContainer, translated, prefs, to, options)
  }

  private hydrateContainerWithCachedTranslation = (
    container: Element | null | undefined,
    cachedResult: TextTranslateResult,
    prefs: FulltextTranslatePrefs,
    to: string,
    options: TranslateOptions,
  ) => {
    if (!container?.ownerDocument) {
      return
    }
    if (this.isContainerTranslatedWith(container, to, options)) {
      this.resetDocumentSettings(container.ownerDocument, prefs)
      return
    }
    this.clearContainerTranslation(container)
    if (prefs.translationDisplayMode === 'internal-comparison') {
      this.applyTranslationStyle(
        container.ownerDocument,
        prefs.translationStyleLevel ?? DEFAULT_TRANSLATION_STYLE_LEVEL,
      )
    }
    wrapFloatingTextNodes(container.ownerDocument, true)
    const textLines = getLines(container, [MTTAG])
    removeAll(textLines, (line) => line.text?.trim() === '')
    if (cachedResult.segments.length !== textLines.length) {
      return
    }
    for (let i = 0; i < cachedResult.segments.length; i++) {
      const segment = cachedResult.segments.find((item) => item.key === String(i))
      const translated = segment?.translatedText?.trim() ?? ''
      if (!translated || i >= textLines.length) {
        continue
      }
      this.applyMtTranslationAfterLine(textLines[i], translated)
    }
    this.resetDocumentSettings(container.ownerDocument, prefs)
    this.setContainerTranslationStamp(container, to, options)
  }

  private async applyDocumentContentChangePreservingViewport(
    doc: IDocument,
    applyChange: () => void | Promise<void>,
  ): Promise<void> {
    await applyChange()
    await this.relayoutAfterContentChange([doc])
  }

  private async applyMultiDocumentContentChangePreservingViewport(
    docs: IDocument[],
    applyChanges: () => void | Promise<void>,
  ): Promise<void> {
    await applyChanges()
    await this.relayoutAfterContentChange(docs)
  }

  private async relayoutAfterContentChange(docs: IDocument[]): Promise<void> {
    for (const doc of docs) {
      const htmlDoc = doc as IHtmlDocument
      if (typeof htmlDoc.resetLayoutSizes === 'function') {
        htmlDoc.resetLayoutSizes()
      }
    }
    const restore = (this.getHtmlRenderer() as { restoreReadingPosition?: () => Promise<void> } | undefined)
      ?.restoreReadingPosition
    if (restore) {
      await restore()
    }
  }

  async dispose(): Promise<void> {
    this.disposed = true
    this.removePreprocess?.()
    this.removePreprocess = undefined
    this.cancelAllTranslateJobs()
    this.clearTranslateCache()
  }
}
