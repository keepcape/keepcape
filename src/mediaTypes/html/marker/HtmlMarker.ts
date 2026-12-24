import { computeHtmlPositionMarkId } from '@/services/mark/positionMarkId'
import { convertBufferToDataUrl } from '@foxycape/core/kernal/common/buffer'
import { isReflowableContentRange, type ReflowableContentRange } from '@foxycape/core/kernal/ContentRange'
import { EventNames } from '@foxycape/core/kernal/EventNames'
import { FileLocation } from '@foxycape/core/kernal'
import type { ILogger } from '@foxycape/core/kernal'
import { injectCssContent } from '@foxycape/core/kernal/html/injector'
import { markToHighlightItem } from '@/services/mark/IHighlighter'
import type { IMarker } from '@/services/mark/IMarker'
import {
  buildMark,
  getReflowableContentRange,
  markMatchesKeyword,
  type Mark,
} from '@/services/mark/Mark'
import {
  isNonPaintableMarkType,
  type CreateMarkOptions,
  type FindMarkTarget,
  type MarkStyle,
  type MarkType,
  type QueryMarkOptions,
} from '@/services/mark/types'
import type { ICollectedImage } from '@/image/ICollectedImage'
import type { IMarkStorage } from '@/storage/IMarkStorage'
import type { IDocument } from '@foxycape/core/kernal'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import {
  resolveVisibleViewportInContentWindow,
  type EdgeRect,
} from '@foxycape/core/kernal/html/geometry'
import { getLayoutGeometry } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import type { IImage } from '@/image/IImage'
import { getSimpleId } from '@/reader-api/getSimpleId'
import type { IOwner } from '@/identity/IOwner'
import { clampRangeToVisibleText, getHtmlSelectionText } from '@/mediaTypes/html/getHtmlSelectionText'
import { buildMtFallbackContentRange } from '@/mediaTypes/html/fulltext/mtFallbackRange'
import { isReadyImageUrl } from '@/mediaTypes/html/image/collectHtmlImages'
import { HtmlHighlighter } from '../highlighter/HtmlHighlighter'
import { DEFAULT_HTML_MARK_COLORS, HTML_MARK_STYLE_ELEMENT_ID } from './HtmlMarkConstants'
import { buildHtmlMarkStylesCss, getDefaultHtmlMarkStyles } from './HtmlMarkStyles'
import {
  bookmarkStartIntersectsViewport,
  createBookmarkRangeFromElements,
  resolveBookmarkVisibleStart,
  type BookmarkRangeDraft,
} from './htmlBookmarkRange'
import {
  contentRangeToDomRange,
  htmlMarkRangeLookup,
  playHtmlGotoAnimation,
  rangeToReflowableContentRange,
} from './HtmlTextHighlighter'
import {
  describeHtmlSelectionRange,
  findHtmlDocumentForRange,
  hydrateHtmlMarkLocation,
  pickResolvableHtmlContentRange,
  resolveHtmlMarkAnchorElement,
  scrollHtmlElementIntoView,
} from './htmlMarkLocation'

export type VisibleBookmarkDraft = BookmarkRangeDraft & {
  url: string
}

export type MarkDataChangePayload = {
  dataType: 'mark'
  action: 'create' | 'update' | 'delete'
  items: Mark[]
}

export class HtmlMarker implements IMarker {
  private readonly renderer: IHtmlRenderer
  private readonly logger: ILogger
  private readonly highlighter: HtmlHighlighter
  private readonly storage: IMarkStorage
  private readonly owner: IOwner
  private readonly cache = new Map<string, Mark>()
  private isInitialized = false

  constructor(
    renderer: IHtmlRenderer,
    storage: IMarkStorage,
    owner: IOwner,
    private readonly resizeImage: IImage['resizeImage'],
    private readonly collectedImage: ICollectedImage,
  ) {
    this.renderer = renderer
    this.storage = storage
    this.owner = owner
    this.logger = this.renderer.owner.loggerFactory.getLogger(this.constructor.name)
    this.highlighter = new HtmlHighlighter(renderer)
  }

  private get simpleId(): string {
    return getSimpleId(this.renderer.owner)
  }

  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return
    }
    if (!this.simpleId) {
      this.logger.warn('HtmlMarker initialize skipped: missing simpleId')
      return
    }
    this.bindEvents()
    await this.loadAllFromStorage()
    this.highlighter.register(this.toPaintableItems(Array.from(this.cache.values())))
    await this.highlighter.syncViewport()
    this.isInitialized = true
  }

  getDefaultColor(markType: MarkType, styleName?: string): string | undefined {
    if (markType !== 'drawline') {
      return DEFAULT_HTML_MARK_COLORS[markType]
    }
    if (styleName) {
      return DEFAULT_HTML_MARK_COLORS[styleName]
    }
    return DEFAULT_HTML_MARK_COLORS.mark_pen
  }

  async getMarkStyles(): Promise<MarkStyle[]> {
    return getDefaultHtmlMarkStyles()
  }

  async createMark(options: CreateMarkOptions): Promise<Mark | null> {
    await this.ensureReady()
    const liveDoc = findHtmlDocumentForRange(this.renderer, options.target)
    const doc =
      liveDoc ??
      (options.url
        ? (this.renderer.getDocument(options.url) as IHtmlDocument | undefined)
        : undefined)
    if (!doc) {
      this.logger.warn('createMark failed: document not found')
      return null
    }
    const root = liveDoc ? doc.getContentContainer() : null
    const target = clampRangeToVisibleText(options.target)
    const providedRange =
      options.contentRange && isReflowableContentRange(options.contentRange)
        ? options.contentRange
        : undefined
    const contentRange =
      (root
        ? rangeToReflowableContentRange(target, root, {
            preferIndexedAnchors: true,
            ignoreMtDescendants: true,
          }) ?? this.buildBookmarkRange(doc)
        : null) ?? providedRange
    if (!contentRange) {
      this.logger.warn('createMark failed: empty contentRange')
      return null
    }
    const fallbackContentRange = root
      ? buildMtFallbackContentRange(target, root) ?? undefined
      : undefined
    const text = (options.text || getHtmlSelectionText(target)).trim()
    const markId = this.computeMarkId(contentRange, doc.url, text, options.imageUrl)
    const existing = this.cache.get(markId)
    if (existing) {
      existing.styleName = options.styleName
      existing.customColor = options.customColor
      existing.imageUrl = options.imageUrl ?? existing.imageUrl
      existing.thumbnail = options.thumbnail ?? existing.thumbnail ?? await this.buildThumbnail(existing.imageUrl, doc.url)
      existing.filePath = options.filePath ?? existing.filePath
      existing.fallbackContentRange = fallbackContentRange
      await this.hydrateMarkLocation(existing, doc.url, target)
      existing.updatedAt = Date.now()
      await this.persist(existing)
      await this.restoreMarks([existing])
      this.emitDataChange('update', [existing])
      return existing
    }
    const mark = buildMark(
      this.simpleId,
      options.type,
      text,
      options.styleName,
      contentRange,
      markId,
      options.customColor,
      doc.url,
    )
    mark.fallbackContentRange = fallbackContentRange
    mark.imageUrl = options.imageUrl
    mark.thumbnail = options.thumbnail ?? await this.buildThumbnail(options.imageUrl, doc.url)
    mark.filePath = options.filePath
    await this.hydrateMarkLocation(mark, doc.url, target)
    this.cache.set(mark.markId, mark)
    await this.persist(mark)
    await this.restoreMarks([mark])
    target.startContainer.ownerDocument?.getSelection()?.removeAllRanges()
    this.emitDataChange('create', [mark])
    return mark
  }

  async restoreMarks(marks: Mark[]): Promise<void> {
    const items = this.toPaintableItems(marks)
    if (items.length === 0) {
      return
    }
    this.highlighter.paint(items)
  }

  async deleteMark(markId: string): Promise<void> {
    await this.ensureReady()
    const mark = this.cache.get(markId)
    this.cache.delete(markId)
    if (this.storage) {
      await this.storage.delete(await this.owner.getOwnerId(), markId)
    }
    await this.remove([markId])
    if (mark) {
      if (isNonPaintableMarkType(mark.type) && mark.type === 'favorite') {
        await this.collectedImage.delete(mark.filePath)
      }
      this.emitDataChange('delete', [mark])
    }
  }

  async deleteMarks(marks: Mark[]): Promise<void> {
    for (const mark of marks) {
      await this.deleteMark(mark.markId)
    }
  }

  async updateMark(markId: string, mark: Mark): Promise<void> {
    await this.ensureReady()
    mark.markId = markId
    mark.updatedAt = Date.now()
    this.cache.set(markId, mark)
    await this.persist(mark)
    await this.restoreMarks([mark])
    this.emitDataChange('update', [mark])
  }

  async getMark(markId: string): Promise<Mark | undefined> {
    return this.cache.get(markId)
  }

  async getMarks(query?: QueryMarkOptions): Promise<Mark[]> {
    let marks = Array.from(this.cache.values())
    if (query?.types?.length) {
      marks = marks.filter((m) => query.types?.includes(m.type))
    }
    if (query?.keyword) {
      marks = marks.filter((m) => markMatchesKeyword(m, query.keyword ?? ''))
    }
    if (query?.url) {
      marks = marks.filter((m) => m.url === query.url)
    }
    return marks
  }

  async remove(markIds: string[]): Promise<void> {
    this.highlighter.remove(markIds)
  }

  async removeAll(): Promise<void> {
    this.highlighter.removeAll()
  }

  async goto(mark: Mark): Promise<void> {
    const root = mark.url ? this.renderer.getDocument(mark.url)?.getContentContainer() : undefined
    const range = pickResolvableHtmlContentRange(root, mark) ?? getReflowableContentRange(mark)
    if (!range || !mark.url) {
      return
    }
    const location = new FileLocation(mark.url)
    location.tagName = range.start.tagName
    location.tagIndex = range.start.tagIndex
    location.textOffset = range.start.textOffset
    location.from = 'mark'
    location.storeCurrent = true
    location.suppressScroll = true
    await this.renderer.owner.goto(location)
    if (!isNonPaintableMarkType(mark.type)) {
      await this.restoreMarks([mark])
    }
    const flow = getLayoutGeometry(this.renderer.htmlOptions)
    const overlayEls = isNonPaintableMarkType(mark.type) ? [] : await this.waitForMarkElements(mark)
    const anchorElement = overlayEls[0] ?? resolveHtmlMarkAnchorElement(this.renderer, mark)
    if (anchorElement) {
      this.ensureMarkStyles(anchorElement.ownerDocument)
    }
    if (flow.flipMode === 'scroll') {
      const domRange = root
        ? contentRangeToDomRange(root.ownerDocument, root, range, htmlMarkRangeLookup)
        : null
      scrollHtmlElementIntoView(this.renderer, (!domRange || domRange.collapsed) ? anchorElement : domRange, flow.blockAxis)
    }
    const animationTargets = isNonPaintableMarkType(mark.type)
      ? (anchorElement ? [anchorElement] : [])
      : (this.highlighter.getElements(mark.markId).length > 0
        ? this.highlighter.getElements(mark.markId)
        : (anchorElement ? [anchorElement] : []))
    playHtmlGotoAnimation(animationTargets)
  }

  private toPaintableItems = (marks: Mark[]) =>
    marks.filter((mark) => !isNonPaintableMarkType(mark.type)).map(markToHighlightItem)

  private ensureMarkStyles = (ownerDocument: Document) => {
    injectCssContent(ownerDocument, buildHtmlMarkStylesCss(), true, HTML_MARK_STYLE_ELEMENT_ID)
  }

  private buildThumbnail = async (imageUrl: string | undefined, docUrl: string) => {
    if (!imageUrl) {
      return undefined
    }
    try {
      const source = await this.resolveImageBlob(imageUrl, docUrl)
      if (!source) {
        return undefined
      }
      const resized = await this.resizeImage(source, 150, 150, {
        quality: 0.9,
        mimetype: 'image/jpeg',
      })
      if (!resized || resized.size <= 0) {
        return undefined
      }
      return convertBufferToDataUrl(resized)
    } catch (error) {
      this.logger.warn('buildThumbnail failed', error)
      return undefined
    }
  }

  private resolveImageBlob = async (imageUrl: string, docUrl: string) => {
    if (isReadyImageUrl(imageUrl)) {
      try {
        const response = await fetch(imageUrl)
        if (response.ok) {
          const blob = await response.blob()
          if (blob.size > 0) {
            return blob
          }
        }
      } catch {
        // Fall through to the package file parser.
      }
    }
    try {
      const blob = await this.renderer.fileParser.getFile(imageUrl, docUrl, 'blob')
      if (blob instanceof Blob && blob.size > 0) {
        return blob
      }
    } catch {
      return undefined
    }
    return undefined
  }

  private waitForMarkElements = async (mark: Mark) => {
    let els = this.highlighter.getElements(mark.markId)
    if (els[0]) {
      return els
    }
    for (let i = 0; i < 8; i++) {
      await new Promise<void>((resolve) => {
        requestAnimationFrame(() => resolve())
      })
      await this.restoreMarks([mark])
      els = this.highlighter.getElements(mark.markId)
      if (els[0]) {
        return els
      }
    }
    return els
  }

  async findMark(target: FindMarkTarget): Promise<{ id: string; type: MarkType } | undefined> {
    const found = this.highlighter.findAt(target)
    if (!found) {
      return undefined
    }
    return { id: found.id, type: found.type }
  }

  async dispose(): Promise<void> {
    this.unbindEvents()
    await this.highlighter.dispose()
    this.cache.clear()
    this.isInitialized = false
  }

  createBookmarkRangeForDocument = (doc: IHtmlDocument): Range | null =>
    this.createBookmarkDraftForDocument(doc)?.range ?? null

  createVisibleBookmarkDraft = async (): Promise<VisibleBookmarkDraft | null> => {
    const doc = this.resolveVisibleBookmarkDocument()
    if (!doc) {
      return null
    }
    return this.createBookmarkDraftForDocument(doc)
  }

  isBookmarked = async (): Promise<boolean> => {
    const visible = await this.findVisibleBookmarks()
    return visible.length > 0
  }

  toggleBookmark = async (): Promise<'added' | 'removed' | null> => {
    const existing = await this.findVisibleBookmarks()
    if (existing.length > 0) {
      await this.deleteMarks(existing)
      return 'removed'
    }
    const draft = await this.createVisibleBookmarkDraft()
    if (!draft) {
      return null
    }
    const created = await this.createMark({
      type: 'bookmark',
      text: draft.text,
      target: draft.range,
      styleName: 'mark_pen',
      imageUrl: draft.imageUrl,
    })
    return created ? 'added' : null
  }

  findVisibleBookmarks = async (): Promise<Mark[]> => {
    const doc = this.resolveVisibleBookmarkDocument(true)
    if (!doc) {
      return []
    }
    const root = doc.getContentContainer()
    const viewport = this.resolveBookmarkViewport(doc)
    if (!root || !viewport) {
      return []
    }
    const bookmarks = await this.getMarks({ types: ['bookmark'], url: doc.url })
    const matched: Mark[] = []
    for (const mark of bookmarks) {
      const contentRange = pickResolvableHtmlContentRange(root, mark) ?? getReflowableContentRange(mark)
      if (!contentRange) {
        continue
      }
      const domRange = contentRangeToDomRange(root.ownerDocument, root, contentRange, htmlMarkRangeLookup)
      if (!domRange || !bookmarkStartIntersectsViewport(domRange, viewport)) {
        continue
      }
      matched.push(mark)
    }
    return matched
  }

  private createBookmarkDraftForDocument = (doc: IHtmlDocument): VisibleBookmarkDraft | null => {
    const visible = this.getVisibleBookmarkElements(doc, false)
    const ownerDocument = doc.getContentContainer()?.ownerDocument
    if (!ownerDocument || visible.length === 0) {
      return null
    }
    const anchored = this.resolveBookmarkElements(doc, visible)
    const draft = createBookmarkRangeFromElements(ownerDocument, anchored.elements, {
      startTextOffset: anchored.startTextOffset,
    })
    if (!draft) {
      return null
    }
    return {
      ...draft,
      url: doc.url,
    }
  }

  private resolveBookmarkElements = (doc: IHtmlDocument, visible: Element[]) => {
    const viewport = this.resolveBookmarkViewport(doc)
    const writingMode = getLayoutGeometry(this.renderer.htmlOptions).writingMode
    const first = visible[0]
    if (!viewport || !first) {
      return { elements: visible, startTextOffset: 0 }
    }
    const start = resolveBookmarkVisibleStart(first, viewport, writingMode)
    if (start.kind === 'fallback') {
      const fullyVisible = doc.getVisibleElements(true)
      if (fullyVisible.length > 0) {
        return { elements: fullyVisible, startTextOffset: 0 }
      }
      return { elements: visible, startTextOffset: 0 }
    }
    return { elements: visible, startTextOffset: start.textOffset }
  }

  private resolveBookmarkViewport = (doc: IHtmlDocument): EdgeRect | null => {
    const contentWindow = doc.getContentContainer()?.ownerDocument?.defaultView
    if (!contentWindow) {
      return null
    }
    const rendererContainerTop = this.renderer.getRendererContainer().getBoundingClientRect().top
    return resolveVisibleViewportInContentWindow(contentWindow, { topInset: rendererContainerTop })
  }

  private resolveVisibleBookmarkDocument = (preferFullyVisible = false): IHtmlDocument | undefined => {
    const visibleDocs = this.renderer.getVisibleDocuments()
    for (const doc of visibleDocs) {
      if (this.getVisibleBookmarkElements(doc, preferFullyVisible).length > 0) {
        return doc
      }
    }
    return this.renderer.getFirstVisibleDocument() ?? undefined
  }

  private getVisibleBookmarkElements = (doc: IHtmlDocument, fullyVisible: boolean) => {
    const preferred = doc.getVisibleElements(fullyVisible)
    if (preferred.length > 0) {
      return preferred
    }
    return fullyVisible ? doc.getVisibleElements() : preferred
  }

  private buildBookmarkRange = (doc: IHtmlDocument): ReflowableContentRange | null => {
    const range = this.createBookmarkRangeForDocument(doc)
    const root = doc.getContentContainer()
    if (!range || !root) {
      return null
    }
    return rangeToReflowableContentRange(range, root, {
      preferIndexedAnchors: true,
      ignoreMtDescendants: true,
    })
  }

  private hydrateMarkLocation = async (mark: Mark, url: string, range?: Range) => {
    try {
      await hydrateHtmlMarkLocation(this.renderer, mark, url, range)
    } catch (error) {
      this.logger.warn('hydrateHtmlMarkLocation failed', error)
    }
  }

  private async ensureReady() {
    if (!this.isInitialized) {
      await this.initialize()
    }
    if (!this.storage) {
      throw new Error('HtmlMarker storage is not ready')
    }
  }

  private bindEvents() {
    this.renderer.owner.events.on(EventNames.DocumentVisibleChange, this.onDocumentVisibleChange)
    this.renderer.owner.events.on(EventNames.DocumentLoad, this.onDocumentLoad)
  }

  private unbindEvents() {
    this.renderer.owner.events.off(EventNames.DocumentVisibleChange, this.onDocumentVisibleChange)
    this.renderer.owner.events.off(EventNames.DocumentLoad, this.onDocumentLoad)
  }

  private onDocumentVisibleChange = (doc: IDocument, isVisible: boolean) => {
    if (!isVisible) {
      return
    }
    this.highlighter.syncViewport({ url: (doc as IHtmlDocument).url })
  }

  private onDocumentLoad = (doc: IDocument) => {
    void this.highlighter.syncViewport({ url: (doc as IHtmlDocument).url }, true)
  }

  private async loadAllFromStorage() {
    if (!this.storage) {
      return
    }
    const all = await this.storage.listByResource(await this.owner.getOwnerId(), this.simpleId)
    this.cache.clear()
    for (const value of all) {
      if (value?.markId) {
        this.cache.set(value.markId, value)
      }
    }
  }

  private async persist(mark: Mark) {
    if (!this.storage) {
      return
    }
    await this.storage.put(await this.owner.getOwnerId(), mark)
  }

  resolveSelectionMarkId = async (range: Range | null, text: string): Promise<string | undefined> => {
    const source = text.trim()
    const simpleId = this.simpleId
    if (!range || !source || !simpleId) {
      return undefined
    }
    const described = describeHtmlSelectionRange(this.renderer, range)
    if (!described) {
      return undefined
    }
    return computeHtmlPositionMarkId(simpleId, described.doc.url, described.contentRange, source)
  }

  private computeMarkId(
    contentRange: ReflowableContentRange,
    url: string,
    text: string,
    imageUrl?: string,
  ): string {
    return computeHtmlPositionMarkId(this.simpleId, url, contentRange, text, imageUrl)
  }

  private emitDataChange(action: 'create' | 'update' | 'delete', items: Mark[]) {
    this.renderer.owner.events.emit(EventNames.DataChange, {
      dataType: 'mark',
      action,
      items,
    } satisfies MarkDataChangePayload)
  }
}
