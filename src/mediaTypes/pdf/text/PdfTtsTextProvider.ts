import {
  EventNames,
  FileLocation,
  type IDocument,
  type LocationFrom,
  type PageChangeOptions,
} from '@foxycape/core/kernal'
import { checkRangeOrElementIsVisible } from '@foxycape/core/kernal/html/geometry'
import { injectCssContent } from '@foxycape/core/kernal/html/injector'
import { scrollElementIntoView } from '@foxycape/core/kernal/html/style'
import type { HighlightItem } from '@/services/mark/IHighlighter'
import type { IPdfDocument } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfDocument'
import type { IPdfRenderer } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfRenderer'
import { throttle } from '@foxycape/core/kernal/web/debounce'
import { PdfHighlighter } from '@/mediaTypes/pdf/highlighter/PdfHighlighter'
import { resolveMatchRectsFromDom } from '@/mediaTypes/pdf/search/matchGeometry'
import { getTextBuilder } from '@/services/texts'
import type { ElementVisibleStatus, ITtsTextProvider, TtsTextFetchOptions } from '@/services/tts/ITtsTextProvider'
import { SpeechLocation, type Utterance } from '@/services/tts/TtsSettings'
import { shouldPauseTtsFollowOnProgress } from '@/services/tts/ttsFollowLocation'
import { buildUtterancesFromSpine, resolveStartPosition } from '@/services/tts/providers/text/buildUtterances'
import { findSentencePosition, findWordPosition } from '@/services/tts/providers/text/textPosition'
import { TTS_HIGHLIGHT_CSS, TTS_HIGHLIGHT_TYPES, TTS_HIT_CLASS, TTS_STYLE_ID, TTS_TYPE, TTS_WORD_CLASS, TTS_WORD_TYPE } from '@/services/tts/providers/text/ttsHighlight'

export interface PdfTtsTextProviderOptions {
  getHighlightWord?: () => boolean
}

const pageNumberOf = (utterance: Utterance) =>
  utterance.extra?.pageNumber ?? (Number.parseInt(utterance.extra?.url ?? '', 10) || 1)

export class PdfTtsTextProvider implements ITtsTextProvider {
  private readonly highlighter: PdfHighlighter
  private readonly currentInstanceId: string
  private isInitialize = false
  private currentUtterance?: Utterance
  private lastSentenceId: string | null = null
  private lastWordId: string | null = null
  private highlightToken = 0
  private allowSyncLocation = true
  private allowSyncLocationBeforePointerdown: boolean | null = null
  private isPointerdown = false
  private isSyncingLocation = false
  private readonly SYNC_LOCATION_THROTTLE_MS = 2000
  private throttledRunSyncLocation: ReturnType<typeof throttle<[Utterance]>> | null = throttle((utterance: Utterance) => {
    void this.runSyncLocation(utterance, false)
  }, 2000)
  private throttledRunSyncLocationTimer: ReturnType<typeof setTimeout> | null = null
  private syncGuardTimer: ReturnType<typeof setTimeout> | null = null
  private viewAreaTimer: ReturnType<typeof setTimeout> | null = null

  constructor(
    private readonly renderer: IPdfRenderer,
    private readonly options: PdfTtsTextProviderOptions = {},
  ) {
    this.highlighter = new PdfHighlighter(renderer)
    this.currentInstanceId = renderer.owner.context?.id ?? renderer.id
  }

  get instanceId(): string {
    return this.currentInstanceId
  }

  private ensureInitialize = async () => {
    if (this.isInitialize) {
      return
    }
    this.isInitialize = true
    this.bindEvents()
    const root = this.renderer.getRendererContainer()
    if (root) {
      injectCssContent(root.ownerDocument, TTS_HIGHLIGHT_CSS, true, TTS_STYLE_ID)
    }
  }

  private bindEvents = () => {
    const events = this.renderer.owner.events
    events.on(EventNames.PdfPageTextRendered, this.onPageTextRendered)
    events.on(EventNames.PageChange, this.onPageChange)
    events.on(EventNames.ProgressChange, this.onProgressChange)
    events.on(EventNames.PdfUpdateViewArea, this.onUpdateViewArea)
    events.on(EventNames.UserChangedProgress, this.onUserChangedProgress)
    events.on(EventNames.DocumentTouchStart, this.onPointerdown)
    events.on(EventNames.DocumentTouchEnd, this.onPointerup)
    events.on(EventNames.DocumentTouchCancel, this.onPointercancel)
  }

  private unbindEvents = () => {
    const events = this.renderer.owner.events
    events.off(EventNames.PdfPageTextRendered, this.onPageTextRendered)
    events.off(EventNames.PageChange, this.onPageChange)
    events.off(EventNames.ProgressChange, this.onProgressChange)
    events.off(EventNames.PdfUpdateViewArea, this.onUpdateViewArea)
    events.off(EventNames.UserChangedProgress, this.onUserChangedProgress)
    events.off(EventNames.DocumentTouchStart, this.onPointerdown)
    events.off(EventNames.DocumentTouchEnd, this.onPointerup)
    events.off(EventNames.DocumentTouchCancel, this.onPointercancel)
  }

  private onPageTextRendered = async (doc?: IDocument, pageNumber?: number) => {
    if (!this.currentUtterance) {
      return
    }
    const utterancePage = pageNumberOf(this.currentUtterance)
    if (pageNumber != null && pageNumber !== utterancePage) {
      return
    }
    if (doc?.url && this.currentUtterance.extra?.url && doc.url !== this.currentUtterance.extra.url) {
      return
    }
    await this.highlight(this.currentUtterance)
    if (this.isPointerdown) {
      return
    }
    const status = await this.checkVisible(this.currentUtterance)
    if (status !== 'unknown') {
      this.allowSyncLocation = status === 'visible'
    }
  }

  private onPageChange = async ({ extra }: PageChangeOptions) => {
    if (this.isSyncingLocation || this.isPointerdown || !this.currentUtterance) {
      return
    }
    if (extra?.trigger === 'app') {
      return
    }
    this.pauseFollowForUserScroll()
  }

  private onProgressChange = async ({ userChangedProgress }: { userChangedProgress: boolean }) => {
    if (!userChangedProgress || this.isSyncingLocation || this.isPointerdown || !this.currentUtterance) {
      return
    }
    this.pauseFollowForUserScroll()
  }

  private onUpdateViewArea = () => {
    if (this.isSyncingLocation || this.isPointerdown || !this.currentUtterance) {
      return
    }
    this.pauseFollowForUserScroll()
  }

  private pauseFollowForUserScroll = () => {
    this.allowSyncLocation = false
    void this.onUserChangedProgress('wheel')
    if (this.viewAreaTimer) {
      clearTimeout(this.viewAreaTimer)
    }
    this.viewAreaTimer = setTimeout(() => {
      this.viewAreaTimer = null
      void this.refreshAllowFromVisibility()
    }, 200)
  }

  private refreshAllowFromVisibility = async () => {
    if (!this.currentUtterance || this.isPointerdown || this.isSyncingLocation) {
      return
    }
    const status = await this.checkVisible(this.currentUtterance)
    if (status !== 'unknown') {
      this.allowSyncLocation = status === 'visible'
    }
  }

  private beginSyncGuard = () => {
    this.isSyncingLocation = true
    if (this.syncGuardTimer) {
      clearTimeout(this.syncGuardTimer)
      this.syncGuardTimer = null
    }
  }

  private endSyncGuard = () => {
    if (this.syncGuardTimer) {
      clearTimeout(this.syncGuardTimer)
    }
    this.syncGuardTimer = setTimeout(() => {
      this.isSyncingLocation = false
      this.syncGuardTimer = null
    }, 400)
  }

  private recreateThrottledSync = () => {
    this.throttledRunSyncLocation = throttle((utterance: Utterance) => {
      void this.runSyncLocation(utterance, false)
    }, this.SYNC_LOCATION_THROTTLE_MS)
  }

  private onUserChangedProgress = async (from?: LocationFrom) => {
    if (!shouldPauseTtsFollowOnProgress(from)) {
      return
    }
    this.throttledRunSyncLocation?.cancel()
    this.throttledRunSyncLocation = null
    if (this.throttledRunSyncLocationTimer) {
      clearTimeout(this.throttledRunSyncLocationTimer)
    }
    this.throttledRunSyncLocationTimer = setTimeout(() => {
      this.recreateThrottledSync()
      this.throttledRunSyncLocationTimer = null
    }, this.SYNC_LOCATION_THROTTLE_MS)
  }

  private onPointerdown = () => {
    this.isPointerdown = true
    this.allowSyncLocationBeforePointerdown = this.allowSyncLocation
    this.allowSyncLocation = false
  }

  private onPointerup = () => {
    this.isPointerdown = false
    if (this.allowSyncLocationBeforePointerdown !== null) {
      this.allowSyncLocation = this.allowSyncLocationBeforePointerdown
      this.allowSyncLocationBeforePointerdown = null
    }
  }

  private onPointercancel = () => {
    this.onPointerup()
  }

  private utteranceHighlightIds = (textId: string) => [
    textId,
    `${textId}-sentence`,
    `${textId}-word`,
  ]

  private removeUtteranceHighlights = (textId: string) => {
    const ids = this.utteranceHighlightIds(textId)
    if (this.lastSentenceId && !ids.includes(this.lastSentenceId)) {
      ids.push(this.lastSentenceId)
    }
    if (this.lastWordId && !ids.includes(this.lastWordId)) {
      ids.push(this.lastWordId)
    }
    this.highlighter.remove(ids)
  }

  private isCurrentHighlight = (token: number, utterance: Utterance) =>
    token === this.highlightToken && this.currentUtterance?.textId === utterance.textId

  private paintRange = async (id: string, type: string, className: string, utterance: Utterance, start: number, end: number) => {
    const pageNumber = pageNumberOf(utterance)
    const pageView = this.renderer.getPageView(pageNumber)
    const pageEl = pageView?.div ?? this.getPageDoc(pageNumber)?.getContentContainer()
    const pdfPage = (await this.renderer.getPdfPage(pageNumber)) ?? pageView?.pdfPage
    if (!pageEl || !pdfPage) {
      return
    }
    const { rects } = await resolveMatchRectsFromDom(
      pageEl,
      pdfPage,
      pageNumber,
      start,
      Math.max(0, end - start),
      pageView,
    )
    if (rects.length === 0 || this.currentUtterance?.textId !== utterance.textId) {
      return
    }
    const item: HighlightItem = {
      id,
      type,
      pageNumber,
      url: utterance.extra?.url,
      className,
      rects,
    }
    this.highlighter.paint([item])
  }

  private getPageDoc = (pageNumber: number): IPdfDocument | undefined =>
    this.renderer.getDocuments().find((doc) => doc.pageNumber === pageNumber)

  highlight = async (utterance: Utterance) => {
    if (this.currentUtterance && this.currentUtterance.textId !== utterance.textId) {
      this.removeUtteranceHighlights(this.currentUtterance.textId)
      this.lastSentenceId = null
      this.lastWordId = null
    }
    this.currentUtterance = utterance
    const token = this.highlightToken
    await this.ensureInitialize()
    if (!this.isCurrentHighlight(token, utterance)) {
      return
    }
    const rawText = utterance.rawText ?? utterance.text
    const baseOffset = utterance.extra.offset ?? 0
    const shouldHighlightWord = this.options.getHighlightWord?.() !== false
    const hasChunks = utterance.chunks?.some((c) => c.type === 'WordBoundary' || c.type === 'SentenceBoundary')
    if (shouldHighlightWord && hasChunks) {
      const sentence = findSentencePosition(rawText, utterance.chunks, utterance.currentTime, baseOffset)
      const sentenceId = sentence ? `${utterance.textId}-sentence` : utterance.textId
      if (sentence) {
        if (this.lastSentenceId && this.lastSentenceId !== sentenceId) {
          this.highlighter.remove([this.lastSentenceId])
        }
        await this.paintRange(sentenceId, TTS_TYPE, TTS_HIT_CLASS, utterance, sentence.sentenceStart, sentence.sentenceEnd)
        if (this.isCurrentHighlight(token, utterance)) {
          this.lastSentenceId = sentenceId
        }
      }
      const word = findWordPosition(rawText, utterance.chunks, utterance.currentTime, baseOffset)
      if (word) {
        const wordId = `${utterance.textId}-word`
        if (this.lastWordId && this.lastWordId !== wordId) {
          this.highlighter.remove([this.lastWordId])
        }
        await this.paintRange(wordId, TTS_WORD_TYPE, TTS_WORD_CLASS, utterance, word.wordStart, word.wordEnd)
        if (this.isCurrentHighlight(token, utterance)) {
          this.lastWordId = wordId
        }
      }
      if (token !== this.highlightToken) {
        this.highlighter.removeByType(TTS_HIGHLIGHT_TYPES)
      }
      return
    }
    if (this.lastSentenceId && this.lastSentenceId !== utterance.textId) {
      this.highlighter.remove([this.lastSentenceId])
    }
    if (this.lastWordId) {
      this.highlighter.remove([this.lastWordId])
      this.lastWordId = null
    }
    await this.paintRange(
      utterance.textId,
      TTS_TYPE,
      TTS_HIT_CLASS,
      utterance,
      utterance.extra.offset ?? 0,
      utterance.extra.endOffset ?? (utterance.extra.offset ?? 0) + utterance.text.length,
    )
    if (token !== this.highlightToken) {
      this.highlighter.removeByType(TTS_HIGHLIGHT_TYPES)
      return
    }
    if (this.currentUtterance?.textId !== utterance.textId) {
      this.highlighter.remove([utterance.textId])
      return
    }
    this.lastSentenceId = utterance.textId
  }

  removeHighlight = async (utterance: Utterance) => {
    const ids = this.utteranceHighlightIds(utterance.textId)
    if (this.lastSentenceId && !ids.includes(this.lastSentenceId) && this.lastSentenceId.startsWith(utterance.textId)) {
      ids.push(this.lastSentenceId)
    }
    if (this.lastWordId && !ids.includes(this.lastWordId) && this.lastWordId.startsWith(utterance.textId)) {
      ids.push(this.lastWordId)
    }
    this.highlighter.remove(ids)
    if (this.lastSentenceId && ids.includes(this.lastSentenceId)) {
      this.lastSentenceId = null
    }
    if (this.lastWordId && ids.includes(this.lastWordId)) {
      this.lastWordId = null
    }
    if (this.currentUtterance?.textId === utterance.textId) {
      this.currentUtterance = undefined
    }
  }

  clearHighlights = async () => {
    this.highlightToken += 1
    this.highlighter.removeByType(TTS_HIGHLIGHT_TYPES)
    this.currentUtterance = undefined
    this.lastSentenceId = null
    this.lastWordId = null
  }

  syncLocation = async (utterance: Utterance, forceSync?: boolean) => {
    await this.ensureInitialize()
    if (forceSync) {
      await this.runSyncLocation(utterance, true)
      return
    }
    this.throttledRunSyncLocation?.(utterance)
  }

  private resolveHighlightElements = (utterance: Utterance) => {
    const ids = [this.lastWordId, this.lastSentenceId, utterance.textId].filter(Boolean) as string[]
    for (const id of ids) {
      const elements = this.highlighter.getElements(id)
      if (elements.length > 0) {
        return elements
      }
    }
    return []
  }

  private runSyncLocation = async (utterance: Utterance, forceSync: boolean) => {
    if (this.isPointerdown || !utterance) {
      return
    }
    if (forceSync) {
      this.allowSyncLocation = true
    }
    if (!this.allowSyncLocation) {
      return
    }
    const status = await this.checkVisible(utterance)
    if (status === 'visible') {
      this.allowSyncLocation = true
      return
    }
    this.beginSyncGuard()
    try {
      const pageNumber = pageNumberOf(utterance)
      const elements = this.resolveHighlightElements(utterance)
      if (elements[0] && this.renderer.currentPage === pageNumber) {
        scrollElementIntoView(elements[0], { block: 'center', inline: 'nearest' }, true)
        return
      }
      const location = new FileLocation(utterance.extra?.url ?? `${pageNumber}`, pageNumber, 'page')
      location.from = 'tts'
      location.current = pageNumber
      location.offsetTop = 50
      await this.renderer.navigator.goto(location)
      const afterGoto = this.resolveHighlightElements(utterance)
      if (afterGoto[0]) {
        scrollElementIntoView(afterGoto[0], { block: 'center', inline: 'nearest' }, true)
      }
    } finally {
      this.endSyncGuard()
    }
  }

  checkVisible = async (utterance: Utterance): Promise<ElementVisibleStatus> => {
    if (!utterance) {
      return 'unknown'
    }
    await this.ensureInitialize()
    const elements = this.resolveHighlightElements(utterance)
    if (elements.length === 0) {
      return 'unknown'
    }
    const container = this.renderer.getRendererContainer()
    const view = container?.ownerDocument.defaultView
    if (!container || !view) {
      return 'unknown'
    }
    const result = checkRangeOrElementIsVisible(container, elements, view)
    return result.visible ? 'visible' : 'hidden'
  }

  getTexts = async (position?: Utterance | SpeechLocation, options?: TtsTextFetchOptions) => {
    await this.ensureInitialize()
    const start = resolveStartPosition(position, {
      url: this.renderer.getFirstVisibleDocument()?.url ?? '',
      offset: 0,
    })
    const builder = await getTextBuilder(this.renderer.fileParser, {
      simpleId: this.renderer.owner.context?.id,
    })
    const spines = await builder.getSpineTexts(undefined, options?.extractingCallback)
    return await buildUtterancesFromSpine(
      spines,
      start,
      this.instanceId,
      options,
      (spine) => ({ pageNumber: spine.fileIndex + 1 }),
    )
  }

  dispose = async () => {
    await this.clearHighlights()
    this.isInitialize = false
    this.unbindEvents()
    this.throttledRunSyncLocation?.cancel()
    if (this.throttledRunSyncLocationTimer) {
      clearTimeout(this.throttledRunSyncLocationTimer)
    }
    if (this.syncGuardTimer) {
      clearTimeout(this.syncGuardTimer)
    }
    if (this.viewAreaTimer) {
      clearTimeout(this.viewAreaTimer)
    }
    await this.highlighter.dispose()
  }
}
