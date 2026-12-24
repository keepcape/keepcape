import { EventNames, FileLocation, type IDocument } from '@foxycape/core/kernal'
import { yieldToMain } from '@foxycape/core/kernal/web/scheduler'
import { getElementIndex } from '@foxycape/core/kernal/html/finder'
import { getPureTextContent } from '@foxycape/core/kernal/html/text'
import { getTextOffsetInElement } from '@foxycape/core/kernal/html/selection'
import { resolveVisibleViewportInContentWindow } from '@foxycape/core/kernal/html/geometry'
import { scrollElementIntoView } from '@foxycape/core/kernal/html/style'
import type { HighlightItem } from '@/services/mark/IHighlighter'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { getLayoutGeometry } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import { HtmlHighlighter } from '@/mediaTypes/html/highlighter/HtmlHighlighter'
import { getSimpleId } from '@/reader-api/getSimpleId'
import {
  rangeRectsIntersectViewport,
  shouldYieldHighlightBatch,
} from '@/mediaTypes/html/highlighter/htmlHighlightViewport'
import { rangeToReflowableContentRange } from '@/mediaTypes/html/marker/HtmlTextHighlighter'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import { createKeywordHistory } from '@/services/search/keywordHistory'
import { buildShowTextSnippet } from '@/services/search/showText'
import {
  DEFAULT_MAX_SEARCH_COUNT,
  SEARCH_TYPE,
  type KeywordDescriptor,
  type SearchMatchOptions,
  type SearchRequest,
  type SearchResult,
} from '@/services/search/types'
import type { HtmlSearchMatch, IHtmlSearcher } from './types'
import {
  charOffsetsToRange,
  remapOffsetsToLiveText,
  resolveRangeAnchorElement,
} from './htmlSearchRange'
import { setSearchHitActive } from './HtmlSearchOverlay'

const emptyResult = (keyword = ''): SearchResult<HtmlSearchMatch> => ({
  keyword,
  finished: true,
  total: 0,
  index: -1,
  items: [],
})

export class HtmlSearcher implements IHtmlSearcher {
  private readonly highlighter: HtmlHighlighter
  private readonly history: ReturnType<typeof createKeywordHistory>
  private result: SearchResult<HtmlSearchMatch> = emptyResult()
  private options: SearchMatchOptions = {
    caseSensitive: false,
    matchDiacritics: false,
    entireWord: false,
  }
  private sourceTextCache = new Map<string, string>()
  private readonly registeredUrls = new Set<string>()
  private searchGeneration = 0
  private cancelled = false
  private disposed = false

  constructor(
    private readonly renderer: IHtmlRenderer,
    private readonly worker: IGlobalWorker,
    private readonly storage: IKVStorage,
  ) {
    this.highlighter = new HtmlHighlighter(renderer)
    const simpleId = getSimpleId(renderer.owner)
    this.history = createKeywordHistory(storage, simpleId)
    this.bindEvents()
  }

  getOptions(): SearchMatchOptions {
    return { ...this.options }
  }

  setOptions(options: Partial<SearchMatchOptions>) {
    this.options = { ...this.options, ...options }
  }

  getResult(): SearchResult<HtmlSearchMatch> {
    return this.result
  }

  async getSearchKeywords(): Promise<KeywordDescriptor[]> {
    return this.history.getSearchKeywords()
  }

  async removeSearchKeyword(keyword: string): Promise<void> {
    await this.history.removeSearchKeyword(keyword)
  }

  async search(request: SearchRequest): Promise<SearchResult<HtmlSearchMatch>> {
    const query = request.query?.trim() ?? ''
    if (!query) {
      await this.removeAll(true)
      return this.result
    }

    this.options = {
      caseSensitive: !!request.caseSensitive,
      matchDiacritics: !!request.matchDiacritics,
      entireWord: !!request.entireWord,
    }
    const maxCount = request.maxSearchCount ?? DEFAULT_MAX_SEARCH_COUNT
    const generation = ++this.searchGeneration
    this.cancelled = false
    this.sourceTextCache.clear()
    this.registeredUrls.clear()
    this.highlighter.removeAll()
    this.result = {
      keyword: query,
      finished: false,
      total: 0,
      index: -1,
      items: [],
    }

    const documents = this.renderer.getDocuments()
    const loaded = this.renderer.getLoadedDocuments()
    const ordered: IHtmlDocument[] = []
    const seen = new Set<string>()
    for (const doc of loaded) {
      if (seen.has(doc.url)) {
        continue
      }
      seen.add(doc.url)
      ordered.push(doc)
    }
    for (const doc of documents) {
      if (seen.has(doc.url)) {
        continue
      }
      seen.add(doc.url)
      ordered.push(doc)
    }

    const items: HtmlSearchMatch[] = []
    let truncated = false
    for (const doc of ordered) {
      if (this.cancelled || generation !== this.searchGeneration) {
        return this.result
      }
      const text = await this.getSearchSourceText(doc)
      this.sourceTextCache.set(doc.url, text)
      if (!text) {
        continue
      }
      const remaining = maxCount - items.length
      const hits = await this.worker.search({
        text,
        query,
        caseSensitive: this.options.caseSensitive,
        matchDiacritics: this.options.matchDiacritics,
        entireWord: this.options.entireWord,
        searchedCount: items.length,
        maxSearchCount: maxCount,
      })
      const limited = hits.slice(0, remaining)
      for (const hit of limited) {
        items.push({
          id: `h-${doc.url}-${hit.start}-${hit.length}`,
          index: items.length,
          start: hit.start,
          length: hit.length,
          url: doc.url,
          currentPercentage: text.length > 0 ? hit.start / text.length : 0,
        })
      }
      if (hits.length > remaining || items.length >= maxCount) {
        truncated = true
        break
      }
    }

    if (generation !== this.searchGeneration) {
      return this.result
    }

    this.result = {
      keyword: query,
      finished: !truncated,
      total: items.length,
      index: -1,
      items,
    }
    await this.paintLoadedDocuments()
    return this.result
  }

  async goto(item: HtmlSearchMatch): Promise<void> {
    if (!item) {
      return
    }
    this.result.index = item.index
    const doc = this.renderer.getDocument(item.url) as IHtmlDocument | undefined
    if (!doc) {
      return
    }
    await doc.load()
    await this.ensureDocumentHighlights(doc)
    const root = doc.getContentContainer()
    const range = root ? this.resolveSearchRange(item, root) : null
    const isScroll = getLayoutGeometry(this.renderer.htmlOptions).flipMode === 'scroll'
    const alreadyVisible = this.isSearchRangeVisible(doc, range)
    if (alreadyVisible) {
      await this.highlightActive(item.id, !isScroll)
      await this.persistCurrentKeyword()
      return
    }
    const location = new FileLocation(item.url, 1, 'ratio')
    location.from = 'search'
    location.current = item.currentPercentage
    location.storeCurrent = false
    const anchor = range ? resolveRangeAnchorElement(range) : null
    if (range && anchor && root) {
      location.tagName = anchor.tagName
      location.tagIndex = getElementIndex(root, anchor)
      location.textOffset = getTextOffsetInElement(anchor, range.startContainer, range.startOffset)
    }
    await this.renderer.navigator.goto(location)
    await yieldToMain()
    await this.highlightActive(item.id, !isScroll)
    await this.persistCurrentKeyword()
  }

  async gotoNext(): Promise<void> {
    if (this.result.items.length === 0) {
      return
    }
    const next = Math.min(this.result.index + 1, this.result.items.length - 1)
    await this.goto(this.result.items[next])
  }

  async gotoPrevious(): Promise<void> {
    if (this.result.items.length === 0) {
      return
    }
    const prev = Math.max(this.result.index - 1, 0)
    await this.goto(this.result.items[prev])
  }

  async highlightActive(itemIdOrIndex: string | number, doScroll = false): Promise<void> {
    const item =
      typeof itemIdOrIndex === 'number'
        ? this.result.items[itemIdOrIndex]
        : this.result.items.find((x) => x.id === itemIdOrIndex)
    if (!item) {
      return
    }
    this.result.index = item.index
    this.highlighter.setActive(item.id)
    const doc = this.renderer.getDocument(item.url) as IHtmlDocument | undefined
    if (doc?.getLoadStatus() === 'success') {
      await this.ensureDocumentHighlights(doc)
      await this.highlighter.syncViewport({ url: doc.url })
    }
    const root = doc?.getContentContainer()
    const ownerDocument = root?.ownerDocument
    if (!ownerDocument) {
      return
    }
    const scrolledToOverlay = setSearchHitActive(
      ownerDocument,
      item.id,
      doScroll
        ? (el) => {
            scrollElementIntoView(el, { block: 'nearest', inline: 'nearest' }, true)
          }
        : undefined,
    )
    if (doScroll && !scrolledToOverlay && root) {
      const range = this.resolveSearchRange(item, root)
      const anchor = range ? resolveRangeAnchorElement(range) : null
      if (anchor) {
        scrollElementIntoView(anchor, { block: 'nearest', inline: 'nearest' }, true)
      }
    }
  }

  async ensureShowText(item: HtmlSearchMatch): Promise<string> {
    if (item.showText) {
      return item.showText
    }
    let text = this.sourceTextCache.get(item.url)
    if (text == null) {
      const doc = this.renderer.getDocument(item.url) as IHtmlDocument | undefined
      text = doc ? await this.getSearchSourceText(doc) : ''
      if (doc) {
        this.sourceTextCache.set(item.url, text)
      }
    }
    if (!text) {
      return ''
    }
    item.showText = buildShowTextSnippet(text, item.start, item.length)
    return item.showText
  }

  async removeAll(reset: boolean): Promise<void> {
    if (reset) {
      this.cancelled = true
      this.searchGeneration++
    }
    this.highlighter.removeAll()
    this.registeredUrls.clear()
    if (reset) {
      this.result = emptyResult()
      this.sourceTextCache.clear()
    }
  }

  async dispose(): Promise<void> {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.unbindEvents()
    await this.removeAll(true)
    await this.highlighter.dispose()
  }

  private persistCurrentKeyword = async () => {
    const keyword = this.result.keyword.trim()
    if (!keyword || this.result.total <= 0) {
      return
    }
    await this.history.saveKeyword(keyword, this.result.total)
  }

  protected getSearchSourceText = async (doc: IHtmlDocument) => {
    if (doc.getLoadStatus() === 'success') {
      const live = doc.getContentContainer()
      if (live) {
        return getPureTextContent(live) ?? ''
      }
    }
    const body = await doc.getVirtualContentContainer(true)
    return getPureTextContent(body) ?? ''
  }

  protected getLiveText = (root: Element) => getPureTextContent(root) ?? ''

  protected offsetsToRange = (root: Element, start: number, length: number) =>
    charOffsetsToRange(root, start, length)

  private resolveSearchRange = (item: HtmlSearchMatch, root: Element) => {
    const liveText = this.getLiveText(root)
    const cached = this.sourceTextCache.get(item.url)
    const needle = cached?.slice(item.start, item.start + item.length)
    const mapped = remapOffsetsToLiveText(liveText, item.start, item.length, needle)
    return this.offsetsToRange(root, mapped.start, mapped.length)
  }

  private toHighlightItem = (item: HtmlSearchMatch, root: Element, liveText: string): HighlightItem | null => {
    const cached = this.sourceTextCache.get(item.url)
    const needle = cached?.slice(item.start, item.start + item.length)
    const mapped = remapOffsetsToLiveText(liveText, item.start, item.length, needle)
    const range = this.offsetsToRange(root, mapped.start, mapped.length)
    if (!range) {
      return null
    }
    const contentRange = rangeToReflowableContentRange(range, root)
    return {
      id: item.id,
      type: SEARCH_TYPE,
      url: item.url,
      contentRange: contentRange ?? undefined,
      range,
      active: this.result.index >= 0 && this.result.items[this.result.index]?.id === item.id,
    }
  }

  private ensureDocumentHighlights = async (doc: IHtmlDocument) => {
    if (doc.getLoadStatus() !== 'success' || this.registeredUrls.has(doc.url)) {
      return
    }
    const root = doc.getContentContainer()
    if (!root) {
      return
    }
    const matches = this.result.items.filter((item) => item.url === doc.url)
    if (matches.length === 0 && !this.result.finished) {
      return
    }
    this.registeredUrls.add(doc.url)
    const generation = this.searchGeneration
    const liveText = this.getLiveText(root)
    const highlights: HighlightItem[] = []
    for (let i = 0; i < matches.length; i++) {
      if (this.cancelled || generation !== this.searchGeneration) {
        this.registeredUrls.delete(doc.url)
        return
      }
      const highlight = this.toHighlightItem(matches[i], root, liveText)
      if (highlight) {
        highlights.push(highlight)
      }
      if (shouldYieldHighlightBatch(i)) {
        await yieldToMain()
      }
    }
    if (this.cancelled || generation !== this.searchGeneration) {
      this.registeredUrls.delete(doc.url)
      return
    }
    if (highlights.length > 0) {
      this.highlighter.register(highlights)
    }
  }

  private paintDocument = async (doc: IHtmlDocument) => {
    await this.ensureDocumentHighlights(doc)
    await this.highlighter.syncViewport({ url: doc.url })
  }

  private paintLoadedDocuments = async () => {
    for (const doc of this.renderer.getLoadedDocuments()) {
      await this.paintDocument(doc)
    }
  }

  private isSearchRangeVisible = (doc: IHtmlDocument, range: Range | null) => {
    if (!range || doc.getLoadStatus() !== 'success') {
      return false
    }
    if (getLayoutGeometry(this.renderer.htmlOptions).flipMode !== 'scroll') {
      return false
    }
    const contentWindow = doc.getContentContainer()?.ownerDocument.defaultView
    if (!contentWindow) {
      return false
    }
    const viewport = resolveVisibleViewportInContentWindow(contentWindow)
    if (!viewport) {
      return false
    }
    if (rangeRectsIntersectViewport(range.getClientRects(), viewport)) {
      return true
    }
    return rangeRectsIntersectViewport([range.getBoundingClientRect()], viewport)
  }

  private bindEvents() {
    this.renderer.owner.events.on(EventNames.DocumentLoad, this.onDocumentLoad)
    this.renderer.owner.events.on(EventNames.DocumentVisibleChange, this.onDocumentVisibleChange)
  }

  private unbindEvents() {
    this.renderer.owner.events.off(EventNames.DocumentLoad, this.onDocumentLoad)
    this.renderer.owner.events.off(EventNames.DocumentVisibleChange, this.onDocumentVisibleChange)
  }

  private onDocumentLoad = (doc: IDocument) => {
    void this.paintDocument(doc as IHtmlDocument)
  }

  private onDocumentVisibleChange = (doc: IDocument, visible: boolean) => {
    if (!visible) {
      return
    }
    void this.paintDocument(doc as IHtmlDocument)
  }
}
