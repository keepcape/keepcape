import {
  EventNames,
  FileLocation,
  type IDocument,
  type LocationFrom,
  type PageChangeOptions,
} from '@foxycape/core/kernal'
import {
  applyContainerInset,
  normalizeBaseRectsInDisplayWindow,
} from '@foxycape/core/kernal/html/geometry'
import { getLayoutGeometry } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import { getDocumentBody, getElementIndex } from '@foxycape/core/kernal/html/finder'
import { injectCssContent } from '@foxycape/core/kernal/html/injector'
import { getTextOffsetInElement } from '@foxycape/core/kernal/html/selection'
import type { HighlightItem } from '@/services/mark/IHighlighter'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { throttle } from '@foxycape/core/kernal/web/debounce'
import { HtmlHighlighter } from '@/mediaTypes/html/highlighter/HtmlHighlighter'
import { rangeToReflowableContentRange } from '@/mediaTypes/html/marker/HtmlTextHighlighter'
import { charOffsetsToRange } from '@/mediaTypes/html/search/htmlSearchRange'
import { getTextBuilder } from '@/services/texts'
import type { ElementVisibleStatus, ITtsTextProvider, TtsTextFetchOptions } from '@/services/tts/ITtsTextProvider'
import { SpeechLocation, type Utterance } from '@/services/tts/TtsSettings'
import {
  projectReadingSpan,
  relationFromReadingSpans,
  resolveFollowFromRelation,
  shouldPauseTtsFollowOnProgress,
  shouldSyncTtsToLocation,
  visibleFromRelation,
  type TtsUserToHighlight,
} from '@/services/tts/ttsFollowLocation'
import { buildUtterancesFromSpine, resolveStartPosition, type TtsStartPosition } from '@/services/tts/providers/text/buildUtterances'
import { findSentencePosition, findWordPosition } from '@/services/tts/providers/text/textPosition'
import { TTS_HIGHLIGHT_CSS, TTS_HIGHLIGHT_TYPES, TTS_HIT_CLASS, TTS_STYLE_ID, TTS_TYPE, TTS_WORD_CLASS, TTS_WORD_TYPE } from '@/services/tts/providers/text/ttsHighlight'
import { resolveFlowSpineBreaks } from './htmlSpineBreaks'

export interface HtmlTtsTextProviderOptions {
  getHighlightWord?: () => boolean
}

export class HtmlTtsTextProvider implements ITtsTextProvider {
  private readonly highlighter: HtmlHighlighter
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
    protected readonly renderer: IHtmlRenderer,
    private readonly options: HtmlTtsTextProviderOptions = {},
  ) {
    this.highlighter = new HtmlHighlighter(renderer)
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
    for (const doc of this.renderer.getLoadedDocuments()) {
      this.injectCss(doc)
    }
  }

  private injectCss = (doc: IDocument) => {
    const root = doc.getContentContainer()?.ownerDocument
    if (root) {
      injectCssContent(root, TTS_HIGHLIGHT_CSS, true, TTS_STYLE_ID)
    }
  }

  private bindEvents = () => {
    const events = this.renderer.owner.events
    events.on(EventNames.DocumentLoad, this.onDocumentLoad)
    events.on(EventNames.DocumentDisposing, this.onDocumentDisposing)
    events.on(EventNames.PageChange, this.onPageChange)
    events.on(EventNames.ProgressChange, this.onProgressChange)
    events.on(EventNames.UserChangedProgress, this.onUserChangedProgress)
    events.on(EventNames.ReaderOriginalScroll, this.onReaderScroll)
    events.on(EventNames.DocumentTouchStart, this.onPointerdown)
    events.on(EventNames.DocumentTouchEnd, this.onPointerup)
    events.on(EventNames.DocumentTouchCancel, this.onPointercancel)
  }

  private unbindEvents = () => {
    const events = this.renderer.owner.events
    events.off(EventNames.DocumentLoad, this.onDocumentLoad)
    events.off(EventNames.DocumentDisposing, this.onDocumentDisposing)
    events.off(EventNames.PageChange, this.onPageChange)
    events.off(EventNames.ProgressChange, this.onProgressChange)
    events.off(EventNames.UserChangedProgress, this.onUserChangedProgress)
    events.off(EventNames.ReaderOriginalScroll, this.onReaderScroll)
    events.off(EventNames.DocumentTouchStart, this.onPointerdown)
    events.off(EventNames.DocumentTouchEnd, this.onPointerup)
    events.off(EventNames.DocumentTouchCancel, this.onPointercancel)
  }

  private onDocumentLoad = async (doc: IDocument) => {
    this.injectCss(doc)
    if (this.currentUtterance?.extra?.url === doc.url) {
      await this.highlight(this.currentUtterance)
    }
  }

  private onDocumentDisposing = async (doc: IDocument) => {
    if (doc.url === this.currentUtterance?.extra?.url) {
      this.lastSentenceId = null
      this.lastWordId = null
    }
  }

  private onPageChange = async ({ extra }: PageChangeOptions) => {
    if (extra?.trigger !== 'user' || this.isSyncingLocation || this.isPointerdown || !this.currentUtterance) {
      return
    }
    await this.refreshAllowFromRelation()
  }

  private onProgressChange = async () => {
    if (this.isSyncingLocation || this.isPointerdown || !this.currentUtterance) {
      return
    }
    if (!this.renderer.owner.context.userChangedProgress) {
      return
    }
    await this.refreshAllowFromRelation()
  }

  private onReaderScroll = () => {
    if (this.isSyncingLocation || this.isPointerdown || !this.currentUtterance) {
      return
    }
    this.pauseFollowThrottle()
    if (this.viewAreaTimer) {
      clearTimeout(this.viewAreaTimer)
    }
    this.viewAreaTimer = setTimeout(() => {
      this.viewAreaTimer = null
      void this.refreshAllowFromRelation()
    }, 80)
  }

  private recreateThrottledSync = () => {
    this.throttledRunSyncLocation = throttle((utterance: Utterance) => {
      void this.runSyncLocation(utterance, false)
    }, this.SYNC_LOCATION_THROTTLE_MS)
  }

  private pauseFollowThrottle = () => {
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

  private refreshAllowFromRelation = async () => {
    if (!this.currentUtterance || this.isPointerdown || this.isSyncingLocation) {
      return
    }
    const relation = await this.resolveUserToHighlight(this.currentUtterance)
    this.allowSyncLocation = resolveFollowFromRelation(relation, this.allowSyncLocation)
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

  private onUserChangedProgress = async (from?: LocationFrom) => {
    if (!shouldPauseTtsFollowOnProgress(from)) {
      return
    }
    this.pauseFollowThrottle()
  }

  private onPointerdown = () => {
    this.isPointerdown = true
    this.allowSyncLocationBeforePointerdown = this.allowSyncLocation
    this.allowSyncLocation = false
  }

  private onPointerup = () => {
    this.isPointerdown = false
    const previous = this.allowSyncLocationBeforePointerdown
    this.allowSyncLocationBeforePointerdown = null
    if (previous !== null) {
      this.allowSyncLocation = previous
    }
    void this.refreshAllowFromRelation()
  }

  private onPointercancel = () => {
    this.onPointerup()
  }

  private resolveDoc = (url?: string): IHtmlDocument | undefined => {
    if (url) {
      return this.renderer.getDocument(url) as IHtmlDocument | undefined
    }
    return this.renderer.getFirstVisibleDocument() as IHtmlDocument | undefined
  }

  protected resolveRange = (doc: IHtmlDocument, start: number, end: number) => {
    const root = doc.getContentContainer()
    if (!root) {
      return null
    }
    return charOffsetsToRange(root, start, Math.max(0, end - start))
  }

  protected resolveRanges = (doc: IHtmlDocument, start: number, end: number): Range[] => {
    const range = this.resolveRange(doc, start, end)
    return range ? [range] : []
  }

  private paintRange = (id: string, type: string, className: string, utterance: Utterance, start: number, end: number) => {
    const doc = this.resolveDoc(utterance.extra?.url)
    if (!doc) {
      return
    }
    const ranges = this.resolveRanges(doc, start, end)
    const root = doc.getContentContainer()
    const range = ranges[0]
    if (!range || !root) {
      return
    }
    const item: HighlightItem = {
      id,
      type,
      url: utterance.extra?.url,
      range,
      ranges,
      className,
      contentRange: rangeToReflowableContentRange(range, root) ?? undefined,
    }
    this.highlighter.paint([item])
  }

  highlight = async (utterance: Utterance) => {
    const token = this.highlightToken
    await this.ensureInitialize()
    if (token !== this.highlightToken || !utterance?.extra?.url) {
      return
    }
    this.currentUtterance = utterance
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
        this.paintRange(sentenceId, TTS_TYPE, TTS_HIT_CLASS, utterance, sentence.sentenceStart, sentence.sentenceEnd)
        this.lastSentenceId = sentenceId
      }
      const word = findWordPosition(rawText, utterance.chunks, utterance.currentTime, baseOffset)
      if (word) {
        const wordId = `${utterance.textId}-word`
        if (this.lastWordId && this.lastWordId !== wordId) {
          this.highlighter.remove([this.lastWordId])
        }
        this.paintRange(wordId, TTS_WORD_TYPE, TTS_WORD_CLASS, utterance, word.wordStart, word.wordEnd)
        this.lastWordId = wordId
      }
      if (token !== this.highlightToken) {
        this.highlighter.removeByType(TTS_HIGHLIGHT_TYPES)
      }
      return
    }
    this.paintRange(
      utterance.textId,
      TTS_TYPE,
      TTS_HIT_CLASS,
      utterance,
      utterance.extra.offset ?? 0,
      utterance.extra.endOffset ?? (utterance.extra.offset ?? 0) + utterance.text.length,
    )
    if (token !== this.highlightToken) {
      this.highlighter.removeByType(TTS_HIGHLIGHT_TYPES)
    }
  }

  removeHighlight = async (utterance: Utterance) => {
    const ids = [utterance.textId]
    if (this.lastSentenceId) {
      ids.push(this.lastSentenceId)
    }
    if (this.lastWordId) {
      ids.push(this.lastWordId)
    }
    this.highlighter.remove(ids)
    if (this.currentUtterance?.textId === utterance.textId) {
      this.lastSentenceId = null
      this.lastWordId = null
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

  private resolveSpokenRange = (utterance: Utterance) => {
    const doc = this.resolveDoc(utterance.extra?.url)
    if (!doc) {
      return null
    }
    const rawText = utterance.rawText ?? utterance.text
    const baseOffset = utterance.extra.offset ?? 0
    const shouldHighlightWord = this.options.getHighlightWord?.() !== false
    if (shouldHighlightWord) {
      const word = findWordPosition(rawText, utterance.chunks, utterance.currentTime, baseOffset)
      if (word) {
        const wordRange = this.resolveRange(doc, word.wordStart, word.wordEnd)
        if (wordRange) {
          return wordRange
        }
      }
      const sentence = findSentencePosition(rawText, utterance.chunks, utterance.currentTime, baseOffset)
      if (sentence) {
        const sentenceRange = this.resolveRange(doc, sentence.sentenceStart, sentence.sentenceEnd)
        if (sentenceRange) {
          return sentenceRange
        }
      }
    }
    const start = utterance.extra?.offset ?? 0
    const end = utterance.extra?.endOffset ?? start + (utterance.text?.length ?? 0)
    return this.resolveRange(doc, start, end)
  }

  private visibilityMargin = () => ({
    top: 0,
    bottom: 0,
  })

  private resolveUserToHighlight = async (utterance: Utterance): Promise<TtsUserToHighlight> => {
    if (!utterance) {
      return 'unknown'
    }
    await this.ensureInitialize()
    const container = this.renderer.getRendererContainer()
    const view = container?.ownerDocument.defaultView
    if (!container || !view) {
      return 'unknown'
    }
    const spoken = this.resolveSpokenRange(utterance) ?? this.resolveHighlightElements(utterance)
    if (!spoken || (Array.isArray(spoken) && spoken.length === 0)) {
      return 'unknown'
    }
    const normalized = normalizeBaseRectsInDisplayWindow(spoken, view)
    if (!normalized?.inSameWindow || normalized.normalizedRects.length === 0) {
      return 'unknown'
    }
    const flow = getLayoutGeometry(this.renderer.htmlOptions)
    const followAxis = flow.flipMode === 'page' ? flow.pageAxis : flow.blockAxis
    const followSign = flow.flipMode === 'page' ? flow.pageSign : flow.blockSign
    const viewport = applyContainerInset(container.getBoundingClientRect(), this.visibilityMargin())
    let spokenStart = Number.POSITIVE_INFINITY
    let spokenEnd = Number.NEGATIVE_INFINITY
    for (const rect of normalized.normalizedRects) {
      const span = projectReadingSpan({
        left: rect.left,
        top: rect.top,
        right: rect.left + rect.width,
        bottom: rect.top + rect.height,
      }, followAxis, followSign)
      spokenStart = Math.min(spokenStart, span.start)
      spokenEnd = Math.max(spokenEnd, span.end)
    }
    const viewportSpan = projectReadingSpan({
      left: viewport.left,
      top: viewport.top,
      right: viewport.left + viewport.width,
      bottom: viewport.top + viewport.height,
    }, followAxis, followSign)
    return relationFromReadingSpans({ start: spokenStart, end: spokenEnd }, viewportSpan)
  }

  private runSyncLocation = async (utterance: Utterance, forceSync: boolean) => {
    if (this.isPointerdown || !utterance) {
      return
    }
    if (forceSync) {
      this.allowSyncLocation = true
    }
    const relation = await this.resolveUserToHighlight(utterance)
    if (relation === 'at-highlight') {
      this.allowSyncLocation = true
      if (!forceSync) {
        return
      }
    }
    if (!shouldSyncTtsToLocation({
      allowSync: this.allowSyncLocation,
      forceSync,
      relation,
    })) {
      return
    }
    const doc = this.resolveDoc(utterance.extra?.url)
    if (!doc) {
      return
    }
    const location = new FileLocation(doc.url)
    location.from = 'tts'
    location.offsetTop = 50
    location.textOffset = utterance.extra?.offset
    const spokenRange = this.resolveSpokenRange(utterance)
    const root = doc.getContentContainer()
    if (spokenRange && root) {
      const contentRange = rangeToReflowableContentRange(spokenRange, root)
      if (contentRange) {
        location.tagName = contentRange.start.tagName
        location.tagIndex = contentRange.start.tagIndex
        location.textOffset = contentRange.start.textOffset
      }
    } else if (root) {
      const elements = this.resolveHighlightElements(utterance)
      if (elements[0]) {
        location.tagName = elements[0].tagName
        location.tagIndex = getElementIndex(root, elements[0])
      }
    }
    this.beginSyncGuard()
    try {
      await this.renderer.navigator.goto(location)
    } finally {
      this.endSyncGuard()
    }
  }

  checkVisible = async (utterance: Utterance): Promise<ElementVisibleStatus> => {
    const relation = await this.resolveUserToHighlight(utterance)
    return visibleFromRelation(relation)
  }

  private resolveVisibleStart = async (): Promise<TtsStartPosition | undefined> => {
    const doc = this.renderer.getFirstVisibleDocument() as IHtmlDocument | undefined
    if (!doc) {
      return undefined
    }
    const root = doc.getContentContainer() ?? (await doc.getVirtualContentContainer(true))
    const body = getDocumentBody(root.ownerDocument)
    const visible = doc.getVisibleElements(true)
    const element = visible[0] ?? body
    if (!element || !body) {
      return { url: doc.url, offset: 0 }
    }
    return {
      url: doc.url,
      offset: getTextOffsetInElement(body, element, 0),
    }
  }

  async getTexts(position?: Utterance | SpeechLocation, options?: TtsTextFetchOptions) {
    await this.ensureInitialize()
    let start = resolveStartPosition(position)
    if (position instanceof SpeechLocation && typeof position.position === 'object' && position.position.element) {
      const doc = this.resolveDoc(position.url)
      const root = doc?.getContentContainer() ?? (await doc?.getVirtualContentContainer(true))
      const body = root ? getDocumentBody(root.ownerDocument) : null
      if (body) {
        start = {
          url: position.url,
          offset: getTextOffsetInElement(body, position.position.element, position.position.offset ?? 0),
        }
      }
    }
    if (!start) {
      start = await this.resolveVisibleStart()
    }
    const builder = await getTextBuilder(this.renderer.fileParser, {
      simpleId: this.renderer.owner.context?.id,
    })
    const spines = await builder.getSpineTexts(undefined, options?.extractingCallback)
    return await buildUtterancesFromSpine(spines, start, this.instanceId, {
      ...options,
      preferStructuralBreaks: true,
      resolveBreaks: resolveFlowSpineBreaks,
    })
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
