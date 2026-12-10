import { EventNames } from '@foxycape/core/kernal/EventNames'
import type { IDocument } from '@foxycape/core/kernal'
import { debounce } from '@foxycape/core/kernal/web/debounce'
import { yieldToMain } from '@foxycape/core/kernal/web/scheduler'
import { injectCssContent } from '@foxycape/core/kernal/html/injector'
import { isReflowableContentRange } from '@foxycape/core/kernal/ContentRange'
import { resolveVisibleViewportInContentWindow, type EdgeRect } from '@foxycape/core/kernal/html/geometry'
import {
  type HighlightItem,
  type HighlightRelayoutScope,
  type IHighlighter,
} from '@/services/mark/IHighlighter'
import {
  MARK_HIGHLIGHT_ID_ATTR,
  MARK_STYLE_ATTR,
  MARK_TYPE_ATTR,
} from '@/services/mark/MarkConstants'
import type { FindMarkTarget } from '@/services/mark/types'
import { isNonPaintableMarkType } from '@/services/mark/types'
import {
  clientRectsToOverlayRects,
  ensureOverlayLayer,
  rangeTextClientRects,
  type OverlayRect,
  type OverlayWritingAxis,
  findOverlayIdAtClientPoint,
  paintRects,
  removeOverlaysById,
} from '@/services/mark/overlay'
import { getCustomColorStyleText, resolveMarkStyleType } from '@/services/mark/markStyles'
import type { WritingMode } from '@foxycape/core/kernal/types'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { getLayoutGeometry } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import {
  HTML_CONTENT_RELATIVE_CLASS,
  HTML_GOTO_ANIMATION_CLASS,
  HTML_MARK_LAYER_CLASS,
  HTML_MARK_MASK_CLASS,
  HTML_MARK_STYLE_ELEMENT_ID,
  HTML_SEARCH_HIT_ACTIVE_CLASS,
  HTML_SEARCH_HIT_CLASS,
  HTML_SEARCH_LAYER_CLASS,
} from '../marker/HtmlMarkConstants'
import { buildHtmlMarkStylesCss } from '../marker/HtmlMarkStyles'
import {
  contentRangeToDomRange,
  htmlMarkRangeLookup,
  resolveHtmlGotoAnimationDelayMs,
} from '../marker/HtmlTextHighlighter'
import { pickResolvableHtmlContentRange } from '../marker/htmlMarkLocation'
import {
  buildHighlightBands,
  filterRectsIntersectingBand,
  isLiveRangeInRoot,
  resolveHighlightBandHit,
  resolveItemAnchorUnion,
  shouldRemeasureHighlight,
  shouldUseHighlightViewport,
  shouldYieldHighlightBatch,
  viewportBandKey,
} from './htmlHighlightViewport'

const writingAxisOf = (writingMode: WritingMode): OverlayWritingAxis =>
  writingMode === 'horizontal-tb' ? 'horizontal' : 'vertical'

type PaintJob = {
  item: HighlightItem
  clipBand?: EdgeRect
}

type MeasuredPaint = {
  item: HighlightItem
  layer: HTMLElement
  rects: OverlayRect[]
}

export class HtmlHighlighter implements IHighlighter {
  private readonly items = new Map<string, HighlightItem>()
  private readonly paintedIds = new Set<string>()
  private readonly lastViewportKeyByUrl = new Map<string, string>()
  private readonly relayoutDebounced: () => void
  private readonly syncDebounced: () => void
  private syncGeneration = 0

  constructor(private readonly renderer: IHtmlRenderer) {
    this.relayoutDebounced = debounce(() => this.syncViewport(undefined, true), 80)
    this.syncDebounced = debounce(() => this.syncViewport(), 100)
    this.bindEvents()
  }

  register(items: HighlightItem[]): void {
    for (const item of items) {
      this.items.set(item.id, item)
    }
  }

  setActive(id: string | null): void {
    for (const item of this.items.values()) {
      item.active = !!id && item.id === id
    }
  }

  paint(items: HighlightItem[]): void {
    this.register(items)
    const byRoot = new Map<HTMLElement, PaintJob[]>()
    for (const item of items) {
      if (isNonPaintableMarkType(item.type)) {
        continue
      }
      const root = this.resolveDocument(item)?.getContentContainer()
      if (!root) {
        continue
      }
      const jobs = byRoot.get(root)
      if (jobs) {
        jobs.push({ item })
      }
      else {
        byRoot.set(root, [{ item }])
      }
    }
    for (const [root, jobs] of byRoot) {
      this.commitPaintJobs(this.measurePaintJobs(jobs, root), [])
    }
  }

  remove(ids: string[]): void {
    for (const doc of this.renderer.getLoadedDocuments()) {
      const root = doc.getContentContainer()?.ownerDocument
      if (root) {
        removeOverlaysById(root, ids, MARK_HIGHLIGHT_ID_ATTR)
      }
    }
    for (const id of ids) {
      this.items.delete(id)
      this.paintedIds.delete(id)
    }
  }

  removeByType(types: string[]): void {
    const ids = Array.from(this.items.values())
      .filter((item) => types.includes(item.type))
      .map((item) => item.id)
    this.remove(ids)
  }

  removeAll(): void {
    const ids = Array.from(this.items.keys())
    this.remove(ids)
    this.lastViewportKeyByUrl.clear()
  }

  getElements(id: string): Element[] {
    if (!id) {
      return []
    }
    const nodes: Element[] = []
    for (const doc of this.renderer.getLoadedDocuments()) {
      const root = doc.getContentContainer()?.ownerDocument
      if (!root) {
        continue
      }
      nodes.push(
        ...Array.from(root.querySelectorAll(`[${MARK_HIGHLIGHT_ID_ATTR}="${CSS.escape(id)}"]`)),
      )
    }
    return nodes
  }

  findAt(target: FindMarkTarget): { id: string; type: string } | undefined {
    if (target.element) {
      const host = target.element.closest<HTMLElement>(`[${MARK_HIGHLIGHT_ID_ATTR}]`)
      if (host) {
        const id = host.getAttribute(MARK_HIGHLIGHT_ID_ATTR)
        const item = id ? this.items.get(id) : undefined
        if (item) {
          return { id: item.id, type: item.type }
        }
      }
    }
    const element = target.element
    const root = element?.ownerDocument
    if (!root) {
      return undefined
    }
    let clientX = target.clientX
    let clientY = target.clientY
    if (clientX == null || clientY == null) {
      if (!element || target.offsetX == null || target.offsetY == null) {
        return undefined
      }
      const box = element.getBoundingClientRect()
      clientX = box.left + target.offsetX
      clientY = box.top + target.offsetY
    }
    const id = findOverlayIdAtClientPoint(
      root,
      HTML_MARK_MASK_CLASS,
      clientX,
      clientY,
      MARK_HIGHLIGHT_ID_ATTR,
    )
    const item = id ? this.items.get(id) : undefined
    if (!item) {
      return undefined
    }
    return { id: item.id, type: item.type }
  }

  relayout(scope?: HighlightRelayoutScope): void {
    void this.syncViewport(scope, true)
  }

  async syncViewport(scope?: HighlightRelayoutScope, remeasure = false): Promise<void> {
    const generation = ++this.syncGeneration
    for (const doc of this.collectDocuments(scope)) {
      if (generation !== this.syncGeneration) {
        return
      }
      await this.syncDocument(doc, remeasure, generation)
    }
  }

  async dispose(): Promise<void> {
    this.syncGeneration++
    this.unbindEvents()
    this.removeAll()
  }

  private collectDocuments = (scope?: HighlightRelayoutScope): IHtmlDocument[] => {
    if (scope?.url) {
      const doc = this.renderer.getDocument(scope.url) as IHtmlDocument | undefined
      return doc ? [doc] : []
    }
    const seen = new Set<string>()
    const docs: IHtmlDocument[] = []
    const add = (doc?: IHtmlDocument) => {
      if (!doc || seen.has(doc.url)) {
        return
      }
      seen.add(doc.url)
      docs.push(doc)
    }
    for (const item of this.items.values()) {
      add(this.resolveDocument(item))
    }
    return docs
  }

  private syncDocument = async (doc: IHtmlDocument, remeasure: boolean, generation: number) => {
    const root = doc.getContentContainer()
    if (!root || doc.getLoadStatus() !== 'success') {
      return
    }
    const docItems = Array.from(this.items.values()).filter((item) => this.itemBelongsToDoc(item, doc))
    if (docItems.length === 0) {
      return
    }
    if (!shouldUseHighlightViewport(docItems.length)) {
      this.commitPaintJobs(
        this.measurePaintJobs(docItems.map((item) => ({ item })), root),
        [],
      )
      return
    }
    const contentWindow = root.ownerDocument.defaultView
    if (!contentWindow) {
      return
    }
    const flow = getLayoutGeometry(this.renderer.htmlOptions)
    const viewport = resolveVisibleViewportInContentWindow(contentWindow)
    if (!viewport) {
      for (let i = 0; i < docItems.length; i++) {
        const item = docItems[i]
        if (!item.active) {
          this.unpaint(item.id)
        }
        if (shouldYieldHighlightBatch(i)) {
          await yieldToMain()
          if (generation !== this.syncGeneration) {
            return
          }
        }
      }
      return
    }
    const viewportKey = viewportBandKey(viewport)
    const viewportMoved = this.lastViewportKeyByUrl.get(doc.url) !== viewportKey
    const toPaint: PaintJob[] = []
    const toUnpaint: string[] = []
    const { paintBand, unloadBand } = buildHighlightBands(viewport, flow.writingMode)
    if (!remeasure && !viewportMoved) {
      for (const item of docItems) {
        if (isNonPaintableMarkType(item.type) || this.paintedIds.has(item.id)) {
          continue
        }
        if (item.active) {
          toPaint.push({ item })
          continue
        }
        const union = resolveItemAnchorUnion(item, root)
        if (union && resolveHighlightBandHit(union, paintBand, unloadBand) === 'paint') {
          toPaint.push({ item, clipBand: paintBand })
        }
      }
    }
    else {
      for (let i = 0; i < docItems.length; i++) {
        const item = docItems[i]
        if (isNonPaintableMarkType(item.type)) {
          continue
        }
        const painted = this.paintedIds.has(item.id)
        if (item.active) {
          if (shouldRemeasureHighlight(painted, remeasure, viewportMoved)) {
            toPaint.push({ item })
          }
        }
        else {
          const union = resolveItemAnchorUnion(item, root)
          if (!union) {
            if (painted) {
              toUnpaint.push(item.id)
            }
          }
          else {
            const hit = resolveHighlightBandHit(union, paintBand, unloadBand)
            if (hit === 'paint') {
              if (shouldRemeasureHighlight(painted, remeasure, viewportMoved)) {
                toPaint.push({ item, clipBand: paintBand })
              }
            }
            else if (hit === 'keep' && painted) {
              if (remeasure) {
                toPaint.push({ item, clipBand: unloadBand })
              }
            }
            else if (hit !== 'keep' && painted) {
              toUnpaint.push(item.id)
            }
          }
        }
        if (shouldYieldHighlightBatch(i)) {
          await yieldToMain()
          if (generation !== this.syncGeneration) {
            return
          }
        }
      }
    }
    if (generation !== this.syncGeneration) {
      return
    }
    if (toPaint.length === 0 && toUnpaint.length === 0) {
      this.lastViewportKeyByUrl.set(doc.url, viewportKey)
      return
    }
    const measured = this.measurePaintJobs(toPaint, root)
    if (generation !== this.syncGeneration) {
      return
    }
    this.commitPaintJobs(measured, toUnpaint)
    this.lastViewportKeyByUrl.set(doc.url, viewportKey)
  }

  private itemBelongsToDoc = (item: HighlightItem, doc: IHtmlDocument) => {
    if (item.url) {
      return item.url === doc.url
    }
    return this.resolveDocument(item) === doc
  }

  private unpaint = (id: string) => {
    if (!this.paintedIds.has(id)) {
      return
    }
    for (const doc of this.renderer.getLoadedDocuments()) {
      const root = doc.getContentContainer()?.ownerDocument
      if (root) {
        removeOverlaysById(root, [id], MARK_HIGHLIGHT_ID_ATTR)
      }
    }
    this.paintedIds.delete(id)
  }

  private measurePaintJobs = (jobs: PaintJob[], root: HTMLElement): { paints: MeasuredPaint[]; failedIds: string[] } => {
    const paints: MeasuredPaint[] = []
    const failedIds: string[] = []
    if (jobs.length === 0) {
      return { paints, failedIds }
    }
    this.ensureStyles(root.ownerDocument)
    const writingMode = this.renderer.writingMode
    const iframe = root.ownerDocument.defaultView?.frameElement as HTMLElement | undefined
    const layers = new Map<string, { layer: HTMLElement; origin: DOMRect }>()
    const layerFor = (isSearch: boolean) => {
      const key = isSearch ? 'search' : 'mark'
      let cached = layers.get(key)
      if (!cached) {
        const layer = ensureOverlayLayer(
          root,
          isSearch ? HTML_SEARCH_LAYER_CLASS : HTML_MARK_LAYER_CLASS,
          {
            relativeClass: HTML_CONTENT_RELATIVE_CLASS,
            sizeElement: iframe,
            sizeToScroll: !iframe,
          },
        )
        cached = { layer, origin: layer.getBoundingClientRect() }
        layers.set(key, cached)
      }
      return cached
    }
    for (const job of jobs) {
      if (!isNonPaintableMarkType(job.item.type)) {
        layerFor(job.item.type === 'search')
      }
    }
    const writingAxis = writingAxisOf(writingMode)
    for (const job of jobs) {
      const { item, clipBand } = job
      if (isNonPaintableMarkType(item.type)) {
        continue
      }
      const ranges = this.resolveRanges(item, root)
      if (ranges.length === 0) {
        failedIds.push(item.id)
        continue
      }
      const isSearch = item.type === 'search'
      const { layer, origin } = layerFor(isSearch)
      const rawRects = ranges.flatMap((range) => rangeTextClientRects(range))
      const sourceRects = clipBand ? filterRectsIntersectingBand(rawRects, clipBand) : rawRects
      const rects = clientRectsToOverlayRects(layer, sourceRects, writingAxis, origin)
      if (rects.length === 0) {
        failedIds.push(item.id)
        continue
      }
      paints.push({ item, layer, rects })
    }
    return { paints, failedIds }
  }

  private commitPaintJobs = (
    measured: { paints: MeasuredPaint[]; failedIds: string[] },
    extraUnpaintIds: string[],
  ) => {
    for (const id of extraUnpaintIds) {
      this.unpaint(id)
    }
    for (const id of measured.failedIds) {
      this.unpaint(id)
    }
    const writingMode = this.renderer.writingMode
    for (const paint of measured.paints) {
      this.commitPaint(paint, writingMode)
    }
  }

  private commitPaint = (paint: MeasuredPaint, writingMode: WritingMode) => {
    const { item, layer, rects } = paint
    const isSearch = item.type === 'search'
    if (isSearch) {
      const className = [
        HTML_SEARCH_HIT_CLASS,
        writingMode !== 'horizontal-tb' ? `${HTML_SEARCH_HIT_CLASS}-${writingMode}` : '',
        item.active ? HTML_SEARCH_HIT_ACTIVE_CLASS : '',
        item.className ?? '',
      ]
        .filter(Boolean)
        .join(' ')
      paintRects(layer, rects, {
        id: item.id,
        className,
        idAttr: MARK_HIGHLIGHT_ID_ATTR,
        attrs: {
          [MARK_TYPE_ATTR]: item.type,
        },
      })
      this.paintedIds.add(item.id)
      return
    }
    const styleName = item.styleName ?? 'mark_pen'
    const styleType = resolveMarkStyleType(styleName, writingMode)
    const animationDelayMs = resolveHtmlGotoAnimationDelayMs(item.id)
    const className = [
      HTML_MARK_MASK_CLASS,
      styleName,
      writingMode !== 'horizontal-tb' ? styleType : '',
      item.className ?? '',
      animationDelayMs != null ? HTML_GOTO_ANIMATION_CLASS : '',
    ]
      .filter(Boolean)
      .join(' ')
    const delayStyle = animationDelayMs != null
      ? `animation-delay:${Math.round(animationDelayMs)}ms;`
      : ''
    paintRects(layer, rects, {
      id: item.id,
      className,
      idAttr: MARK_HIGHLIGHT_ID_ATTR,
      attrs: {
        [MARK_TYPE_ATTR]: item.type,
        [MARK_STYLE_ATTR]: styleName,
      },
      extraStyle: `${getCustomColorStyleText(styleType, item.customColor)}${delayStyle}`,
    })
    this.paintedIds.add(item.id)
  }

  private resolveRanges = (item: HighlightItem, root: Element): Range[] => {
    const live = (item.ranges ?? []).filter((range) => isLiveRangeInRoot(range, root))
    if (live.length > 0) {
      return live
    }
    const range = this.resolveRange(item, root)
    return range ? [range] : []
  }

  private resolveRange = (item: HighlightItem, root: Element): Range | null => {
    const cached = item.range
    if (cached && isLiveRangeInRoot(cached, root)) {
      return cached
    }
    item.range = undefined
    if (!item.contentRange || !isReflowableContentRange(item.contentRange)) {
      return null
    }
    const picked = pickResolvableHtmlContentRange(root, item)
    if (!picked) {
      return null
    }
    const range = contentRangeToDomRange(
      root.ownerDocument,
      root,
      picked,
      item.type === 'search' ? undefined : htmlMarkRangeLookup,
    )
    if (range) {
      item.range = range
    }
    return range
  }

  private resolveDocument = (item: HighlightItem): IHtmlDocument | undefined => {
    if (item.url) {
      return this.renderer.getDocument(item.url) as IHtmlDocument | undefined
    }
    if (item.range) {
      const ownerDocument = item.range.startContainer.ownerDocument
      return this.renderer
        .getDocuments()
        .find((doc) => doc.getContentContainer()?.ownerDocument === ownerDocument)
    }
    return undefined
  }

  private ensureStyles = (ownerDocument: Document) => {
    injectCssContent(ownerDocument, buildHtmlMarkStylesCss(), true, HTML_MARK_STYLE_ELEMENT_ID)
  }

  private bindEvents() {
    const events = this.renderer.owner.events
    events.on(EventNames.LayoutChange, this.onLayoutChange)
    events.on(EventNames.DocumentSizeChange, this.onLayoutChange)
    events.on(EventNames.OptionsChange, this.onLayoutChange)
    events.on(EventNames.ThemeChange, this.onLayoutChange)
    events.on(EventNames.RendererContainerSizeChange, this.onLayoutChange)
    events.on(EventNames.ReaderDebounceScroll, this.onViewportMove)
    events.on(EventNames.PageChange, this.onViewportMove)
    events.on(EventNames.DocumentDisposing, this.onDocumentDisposing)
  }

  private unbindEvents() {
    const events = this.renderer.owner.events
    events.off(EventNames.LayoutChange, this.onLayoutChange)
    events.off(EventNames.DocumentSizeChange, this.onLayoutChange)
    events.off(EventNames.OptionsChange, this.onLayoutChange)
    events.off(EventNames.ThemeChange, this.onLayoutChange)
    events.off(EventNames.RendererContainerSizeChange, this.onLayoutChange)
    events.off(EventNames.ReaderDebounceScroll, this.onViewportMove)
    events.off(EventNames.PageChange, this.onViewportMove)
    events.off(EventNames.DocumentDisposing, this.onDocumentDisposing)
  }

  private onLayoutChange = () => {
    this.relayoutDebounced()
  }

  private onViewportMove = () => {
    if (!this.needsViewportSync()) {
      return
    }
    this.syncDebounced()
  }

  private needsViewportSync = () => {
    const perDoc = new Map<string, number>()
    for (const item of this.items.values()) {
      const key = item.url ?? ''
      const next = (perDoc.get(key) ?? 0) + 1
      if (shouldUseHighlightViewport(next)) {
        return true
      }
      perDoc.set(key, next)
    }
    return false
  }

  private onDocumentDisposing = (doc: IDocument) => {
    const htmlDoc = doc as IHtmlDocument
    for (const item of this.items.values()) {
      if (this.itemBelongsToDoc(item, htmlDoc)) {
        this.unpaint(item.id)
        item.range = undefined
        item.ranges = undefined
      }
    }
    this.lastViewportKeyByUrl.delete(htmlDoc.url)
  }
}
