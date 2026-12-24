import { computePdfPositionMarkId } from '@/services/mark/positionMarkId'
import { isFixedContentRange, type FixedContentRange } from '@foxycape/core/kernal/ContentRange'
import { EventNames } from '@foxycape/core/kernal/EventNames'
import { injectCssContent } from '@foxycape/core/kernal/html/injector'
import type { ILogger } from '@foxycape/core/kernal'
import type { IHighlighter } from '@/services/mark/IHighlighter'
import { markToHighlightItem } from '@/services/mark/IHighlighter'
import type { IMarker } from '@/services/mark/IMarker'
import {
  buildMark,
  getFixedContentRange,
  markMatchesKeyword,
  markMatchesPageNumber,
  parseMarkQueryPageNumber,
  type Mark,
} from '@/services/mark/Mark'
import type {
  CreateMarkOptions,
  FindMarkTarget,
  MarkStyle,
  MarkType,
  QueryMarkOptions,
} from '@/services/mark/types'
import { isNonPaintableMarkType } from '@/services/mark/types'
import type { ICollectedImage } from '@/image/ICollectedImage'
import type { IMarkStorage } from '@/storage/IMarkStorage'
import type { IOwner } from '@/identity/IOwner'
import { getSimpleId } from '@/reader-api/getSimpleId'
import { getSelectionText } from '@foxycape/core/mediaTypes/pdf/shared/geometry/textRects'
import type { IPdfDocument } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfDocument'
import type { IPdfRenderer } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfRenderer'
import { PdfHighlighter } from '../highlighter/PdfHighlighter'
import {
  PDF_GOTO_ANIMATION_CSS,
  playGotoHighlightAnimation,
  waitForPageRendered,
} from './PdfGotoAnimation'
import {
  getPdfDocByPageNumber,
  hydratePdfMarkLocation,
  playPdfContentRangeGotoAnimation,
  scrollPdfElementIntoView,
  selectionToPdfContentRange,
} from './pdfMarkLocation'
import { DEFAULT_MARK_COLORS, PDF_MARK_STYLE_ELEMENT_ID } from './PdfMarkConstants'
import { buildMarkStylesCss, getDefaultMarkStyles } from './PdfMarkStyles'

export type MarkDataChangePayload = {
  dataType: 'mark'
  action: 'create' | 'update' | 'delete'
  items: Mark[]
}

type PdfPageRenderedPayload = {
  pageNumber: number
}

export class PdfMarker implements IMarker {
  private readonly renderer: IPdfRenderer
  private readonly logger: ILogger
  private readonly highlighter: IHighlighter
  private readonly storage: IMarkStorage
  private readonly owner: IOwner
  private readonly cache = new Map<string, Mark>()
  private isInitialized = false

  constructor(
    renderer: IPdfRenderer,
    storage: IMarkStorage,
    owner: IOwner,
    private readonly collectedImage: ICollectedImage,
  ) {
    this.renderer = renderer
    this.storage = storage
    this.owner = owner
    this.logger = this.renderer.owner.loggerFactory.getLogger(this.constructor.name)
    this.highlighter = new PdfHighlighter(renderer)
  }

  private get simpleId(): string {
    return getSimpleId(this.renderer.owner)
  }

  async initialize(): Promise<void> {
    if (this.isInitialized) {
      return
    }
    if (!this.simpleId) {
      this.logger.warn('PdfMarker initialize skipped: missing simpleId')
      return
    }
    this.injectStyles()
    this.bindEvents()
    await this.loadAllFromStorage()
    await this.restoreLoadedPages()
    this.isInitialized = true
  }

  getDefaultColor(markType: MarkType, styleName?: string): string | undefined {
    if (markType !== 'drawline') {
      return DEFAULT_MARK_COLORS[markType]
    }
    if (styleName) {
      return DEFAULT_MARK_COLORS[styleName]
    }
    return DEFAULT_MARK_COLORS.mark_pen
  }

  async getMarkStyles(): Promise<MarkStyle[]> {
    return getDefaultMarkStyles()
  }

  async createMark(options: CreateMarkOptions): Promise<Mark | null> {
    await this.ensureReady()
    const text = (options.text || (() => {
      try {
        return getSelectionText(options.target)
      } catch {
        return ''
      }
    })())?.trim() ?? '';
    let contentRange =
      options.contentRange && isFixedContentRange(options.contentRange)
        ? options.contentRange
        : selectionToPdfContentRange(this.renderer, options.target)
    if (!contentRange && (options.type === 'bookmark' || options.type === 'favorite')) {
      contentRange = this.buildCurrentPageBookmarkRange()
    }
    if (!contentRange) {
      this.logger.warn('createMark failed: empty contentRange')
      return null
    }

    const markId = this.computeMarkId(contentRange, text, options.imageUrl)
    const existing = this.cache.get(markId)
    if (existing) {
      existing.styleName = options.styleName
      existing.customColor = options.customColor
      existing.imageUrl = options.imageUrl ?? existing.imageUrl
      existing.thumbnail = options.thumbnail ?? existing.thumbnail
      existing.filePath = options.filePath ?? existing.filePath
      await hydratePdfMarkLocation(this.renderer, existing, options.target)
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
    )
    mark.imageUrl = options.imageUrl
    mark.thumbnail = options.thumbnail
    mark.filePath = options.filePath
    await hydratePdfMarkLocation(this.renderer, mark, options.target)
    this.cache.set(mark.markId, mark)
    await this.persist(mark)
    await this.restoreMarks([mark])
    this.clearSelection(options.target)
    this.emitDataChange('create', [mark])
    return mark
  }

  async restoreMarks(marks: Mark[]): Promise<void> {
    const items = marks.filter((mark) => !isNonPaintableMarkType(mark.type)).map(markToHighlightItem)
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
      if (mark.type === 'favorite') {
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
    const types = query?.types
    if (types?.length) {
      marks = marks.filter((m) => types.includes(m.type))
    }
    if (query?.keyword) {
      marks = marks.filter((m) => markMatchesKeyword(m, query.keyword ?? ''))
    }
    if (query?.url) {
      marks = this.filterMarksByUrl(marks, query.url)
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
    const pageNumber =
      mark.pageNumber || getFixedContentRange(mark)?.geometries[0]?.pageNumber
    if (!pageNumber) {
      return
    }
    this.renderer.setCurrentPage(pageNumber, false)
    await waitForPageRendered(this.renderer, pageNumber)
    if (isNonPaintableMarkType(mark.type)) {
      if (mark.type === 'favorite' && playPdfContentRangeGotoAnimation(this.renderer, mark)) {
        return
      }
      const pageEl =
        this.getDocByPageNumber(pageNumber)?.getContentContainer() ??
        this.renderer.getPageView(pageNumber)?.div
      this.scrollPdfMarkIntoView(pageEl)
      return
    }
    await this.restoreMarks([mark])

    let masks = this.highlighter.getElements(mark.markId)
    if (!masks[0]) {
      const doc = this.getDocByPageNumber(pageNumber) ?? this.renderer.getDocuments()[0]
      if (doc && this.renderer.pagingNavigator) {
        await this.renderer.pagingNavigator.gotoPage(doc, pageNumber)
        await waitForPageRendered(this.renderer, pageNumber)
        await this.restoreMarks([mark])
        masks = this.highlighter.getElements(mark.markId)
      }
    }
    this.scrollPdfMarkIntoView(masks[0])
    playGotoHighlightAnimation(masks)
  }

  private scrollPdfMarkIntoView = (target: Element | undefined) => {
    scrollPdfElementIntoView(this.renderer, target)
  }

  async findMark(target: FindMarkTarget): Promise<{ id: string; type: MarkType } | undefined> {
    const found = this.highlighter.findAt(target)
    if (!found) {
      return undefined
    }
    return { id: found.id, type: this.cache.get(found.id)?.type ?? found.type }
  }

  async dispose(): Promise<void> {
    this.unbindEvents()
    await this.highlighter.dispose()
    this.cache.clear()
    this.isInitialized = false
  }

  private async ensureReady() {
    if (!this.isInitialized) {
      await this.initialize()
    }
    if (!this.storage) {
      throw new Error('PdfMarker storage is not ready')
    }
  }

  private injectStyles() {
    const root = this.renderer.owner.getRootContainer() ?? this.renderer.getRendererContainer()
    if (!root) {
      return
    }
    injectCssContent(root.ownerDocument, `${buildMarkStylesCss()}${PDF_GOTO_ANIMATION_CSS}`, true, PDF_MARK_STYLE_ELEMENT_ID)
  }

  private bindEvents() {
    this.renderer.owner.events.on(EventNames.PdfPageRendered, this.onPageRendered)
    this.renderer.owner.events.on(EventNames.PdfScaleChanging, this.onScaleChanging)
  }

  private unbindEvents() {
    this.renderer.owner.events.off(EventNames.PdfPageRendered, this.onPageRendered)
    this.renderer.owner.events.off(EventNames.PdfScaleChanging, this.onScaleChanging)
  }

  private onPageRendered = (payload: PdfPageRenderedPayload) => {
    void this.handlePageRendered(payload)
  }

  private handlePageRendered = async (payload: PdfPageRenderedPayload) => {
    const pageNumber = payload?.pageNumber
    if (!pageNumber) {
      return
    }
    const marks = await this.getMarks({ url: String(pageNumber) })
    if (marks.length > 0) {
      await this.restoreMarks(marks)
    }
  }

  private onScaleChanging = () => {
    this.highlighter.relayout()
  }

  private async restoreLoadedPages() {
    const docs = this.renderer.getLoadedDocuments()
    const marks: Mark[] = []
    for (const doc of docs) {
      marks.push(...(await this.getMarks({ url: String(doc.pageNumber) })))
    }
    if (marks.length > 0) {
      await this.restoreMarks(marks)
    }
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

  private filterMarksByUrl = (marks: Mark[], url: string): Mark[] => {
    const trimmed = url.trim()
    if (!trimmed) {
      return marks
    }
    const pageNumber =
      parseMarkQueryPageNumber(trimmed) ?? this.renderer.getDocument(trimmed)?.pageNumber
    if (pageNumber != null) {
      return marks.filter((m) => markMatchesPageNumber(m, pageNumber))
    }
    return marks.filter((m) => m.url === trimmed)
  }

  private getDocByPageNumber(pageNumber: number): IPdfDocument | undefined {
    return getPdfDocByPageNumber(this.renderer, pageNumber)
  }

  resolveSelectionMarkId = async (range: Range | null, text: string): Promise<string | undefined> => {
    const source = text.trim()
    const simpleId = this.simpleId
    if (!range || !source || !simpleId) {
      return undefined
    }
    const contentRange = selectionToPdfContentRange(this.renderer, range)
    if (!contentRange) {
      return undefined
    }
    return computePdfPositionMarkId(simpleId, contentRange, source)
  }

  private computeMarkId(contentRange: FixedContentRange, text: string, imageUrl?: string): string {
    const simpleId = this.simpleId
    return computePdfPositionMarkId(simpleId, contentRange, text, imageUrl)
  }

  private clearSelection(range: Range) {
    const selection = range.startContainer.ownerDocument?.getSelection()
    selection?.removeAllRanges()
  }

  isBookmarked = async (): Promise<boolean> => {
    const doc = this.renderer.getVisibleDocuments()[0]
    const marks = await this.getMarks({ types: ['bookmark'], url: doc?.url })
    return marks.length > 0
  }

  toggleBookmark = async (): Promise<'added' | 'removed' | null> => {
    const doc = this.renderer.getVisibleDocuments()[0]
    const existing = await this.getMarks({ types: ['bookmark'], url: doc?.url })
    if (existing[0]) {
      await this.deleteMark(existing[0].markId)
      return 'removed'
    }
    const el = doc?.getContentContainer()
    if (!el) {
      return null
    }
    const range = el.ownerDocument.createRange()
    range.selectNodeContents(el)
    range.collapse(true)
    const created = await this.createMark({
      type: 'bookmark',
      text: `Page ${this.renderer.currentPage}`,
      target: range,
      styleName: 'mark_pen',
    })
    return created ? 'added' : null
  }

  private buildCurrentPageBookmarkRange = (): FixedContentRange | null => {
    const pageNumber = this.renderer.currentPage || this.renderer.getVisibleDocuments()[0]?.pageNumber
    if (!pageNumber) {
      return null
    }
    const doc = this.getDocByPageNumber(pageNumber)
    const pageEl = doc?.getContentContainer() ?? this.renderer.getPageView(pageNumber)?.div
    const geometry = doc?.getPageGeometry()
    const width = pageEl?.clientWidth || geometry?.displayWidth || 100
    const height = pageEl?.clientHeight || geometry?.displayHeight || 100
    return {
      kind: 'fixed',
      geometries: [
        {
          pageNumber,
          width,
          height,
          shape: 'rect',
          coords: [8, 8, 22, 22],
          rotation: geometry?.rotation ?? 0,
        },
      ],
    }
  }

  private emitDataChange(action: 'create' | 'update' | 'delete', items: Mark[]) {
    const payload: MarkDataChangePayload = {
      dataType: 'mark',
      action,
      items,
    }
    this.renderer.owner.events.emit(EventNames.DataChange, payload)
  }
}

