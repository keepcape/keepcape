import { ElementInitialNumberName, FileLocation, MTTAG } from '@foxycape/core/kernal'
import type { ContentRange, ReflowableContentRange } from '@foxycape/core/kernal/ContentRange'
import { injectCssContent } from '@foxycape/core/kernal/html/injector'
import {
  compareTagName,
  getElementByNameAndIndex,
  getElementIndex,
  hasMtAncestor,
} from '@foxycape/core/kernal/html/finder'
import {
  isNodeVisiblyPresent,
  resolveVisibleTranslationAnchor,
} from '@foxycape/core/kernal/html/translationAnchor'
import { clampRangeToVisibleText } from '@/mediaTypes/html/getHtmlSelectionText'
import { getSimpleId } from '@/reader-api/getSimpleId'
import {
  getReflowableContentRange,
  getReflowableFallbackContentRange,
  type Mark,
} from '@/services/mark/Mark'
import { MARK_HIGHLIGHT_ID_ATTR } from '@/services/mark/MarkConstants'
import {
  clientRectsToOverlayRects,
  ensureOverlayLayer,
  paintRects,
  rangeTextClientRects,
  removeOverlaysById,
} from '@/services/mark/overlay'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { getLocateClientRect, isDomRange } from '@foxycape/core/kernal/html/geometry'
import { getLayoutGeometry } from '@foxycape/core/mediaTypes/html/renderer/layout/resolveLayoutRoute'
import {
  HTML_CONTENT_RELATIVE_CLASS,
  HTML_GOTO_ANIMATION_CLASS,
  HTML_GOTO_ANIMATION_MS,
  HTML_MARK_LAYER_CLASS,
  HTML_MARK_MASK_CLASS,
  HTML_MARK_STYLE_ELEMENT_ID,
} from './HtmlMarkConstants'
import { buildHtmlMarkStylesCss } from './HtmlMarkStyles'
import {
  contentRangeToDomRange,
  htmlMarkRangeLookup,
  playHtmlGotoAnimation,
  rangeToReflowableContentRange,
} from './HtmlTextHighlighter'

const resolveRangeStart = (root: Element, range: ReflowableContentRange) =>
  getElementByNameAndIndex(root, range.start.tagName, range.start.tagIndex, htmlMarkRangeLookup)

const isGeneratedAnchor = (el: Element) => {
  if (compareTagName(el.tagName, MTTAG)) {
    return false
  }
  if (hasMtAncestor(el)) {
    return true
  }
  return !el.getAttribute(ElementInitialNumberName)?.trim()
}

export const pickResolvableHtmlContentRange = (
  root: Element | null | undefined,
  mark: {
    contentRange?: ContentRange
    fallbackContentRange?: ContentRange
  },
): ReflowableContentRange | undefined => {
  const primary = mark.contentRange
    ? getReflowableContentRange({ contentRange: mark.contentRange })
    : undefined
  const fallback = getReflowableFallbackContentRange(mark)
  const resolve = (range: ReflowableContentRange | undefined) =>
    root && range ? resolveRangeStart(root, range) : null
  const canResolve = (range: ReflowableContentRange | undefined) => !!resolve(range)
  const isStable = (range: ReflowableContentRange | undefined) => {
    const el = resolve(range)
    return !!el && !isGeneratedAnchor(el)
  }
  if (primary && isStable(primary)) {
    return primary
  }
  if (fallback && canResolve(fallback)) {
    return fallback
  }
  if (primary && canResolve(primary)) {
    return primary
  }
  return primary ?? fallback
}

export const htmlResourceId = (renderer: IHtmlRenderer): string => getSimpleId(renderer.owner)

export const findHtmlDocumentForRange = (
  renderer: IHtmlRenderer,
  range: Range,
): IHtmlDocument | undefined => {
  const ownerDocument = range.startContainer.ownerDocument
  return renderer
    .getDocuments()
    .find((doc) => doc.getContentContainer()?.ownerDocument === ownerDocument)
}

export const applyHtmlNavPoint = async (renderer: IHtmlRenderer, mark: Mark, url: string, range: Range) => {
  const startElement =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement
  if (!startElement) {
    return
  }
  const navPoint = await renderer.navPointProvider.getNavPoint(url, startElement, 'char')
  if (!navPoint) {
    return
  }
  mark.navUrl = navPoint.url || undefined
  mark.navTitle = navPoint.title || undefined
}

export const computeHtmlMarkProgress = async (
  renderer: IHtmlRenderer,
  mark: Pick<Mark, 'url' | 'contentRange'>,
): Promise<number | undefined> => {
  const range = getReflowableContentRange(mark as Mark)
  if (!range || !mark.url) {
    return undefined
  }
  return renderer.progressTracker.getPercentage(mark.url, {
    tagName: range.start.tagName,
    tagIndex: range.start.tagIndex,
  })
}

export const hydrateHtmlMarkLocation = async (
  renderer: IHtmlRenderer,
  mark: Mark,
  url: string,
  range?: Range,
) => {
  mark.progress = await computeHtmlMarkProgress(renderer, mark)
  if (range) {
    await applyHtmlNavPoint(renderer, mark, url, range)
  }
}

export const describeHtmlSelectionRange = (
  renderer: IHtmlRenderer,
  range: Range,
): { doc: IHtmlDocument; contentRange: NonNullable<ReturnType<typeof rangeToReflowableContentRange>> } | null => {
  const doc = findHtmlDocumentForRange(renderer, range)
  const root = doc?.getContentContainer()
  if (!doc || !root) {
    return null
  }
  const contentRange = rangeToReflowableContentRange(clampRangeToVisibleText(range), root, {
    preferIndexedAnchors: true,
    ignoreMtDescendants: true,
  })
  if (!contentRange) {
    return null
  }
  return { doc, contentRange }
}

export const resolveHtmlMarkAnchorElement = (
  renderer: IHtmlRenderer,
  mark: Pick<Mark, 'url' | 'contentRange' | 'fallbackContentRange'>,
): Element | undefined => {
  if (!mark.url) {
    return undefined
  }
  const root = renderer.getDocument(mark.url)?.getContentContainer()
  const range = pickResolvableHtmlContentRange(root, mark)
  if (!range || !root) {
    return undefined
  }
  const el = resolveRangeStart(root, range)
  return resolveVisibleTranslationAnchor(el) ?? el ?? undefined
}

export const scrollHtmlElementIntoView = (
  renderer: IHtmlRenderer,
  target: Element | Range | undefined,
  blockAxis: 'x' | 'y',
) => {
  if (!target) {
    return
  }
  const scrollElement = renderer.getScrollElement()
  if (!scrollElement) {
    return
  }
  const ownerDocument = isDomRange(target)
    ? target.startContainer.ownerDocument
    : target.ownerDocument
  if (!ownerDocument) {
    return
  }
  const owner = renderer.owner
  const headerOffset = owner.options.redirectPositionOffset
  const targetRect = getLocateClientRect(target)
  const iframe = ownerDocument.defaultView?.frameElement as HTMLElement | undefined
  const iframeRect = iframe?.getBoundingClientRect()
  const scrollRect = scrollElement.getBoundingClientRect()
  if (blockAxis === 'x') {
    const distance = targetRect.x + (iframeRect?.x ?? 0)
    scrollElement.scrollBy(distance - scrollRect.left, 0)
  } else {
    const distance = targetRect.y + (iframeRect?.y ?? 0)
    scrollElement.scrollBy(0, distance - headerOffset - scrollRect.top)
  }
  renderer.progressTracker.notifyProgressChange(true)
}

/** Jump to a mark's content location without painting a highlight. */
export const gotoHtmlContentLocation = async (
  renderer: IHtmlRenderer,
  mark: Pick<Mark, 'url' | 'contentRange' | 'fallbackContentRange'>,
) => {
  const root = mark.url ? renderer.getDocument(mark.url)?.getContentContainer() : undefined
  const range = pickResolvableHtmlContentRange(root, mark)
  if (!range || !mark.url) {
    return
  }
  const location = new FileLocation(mark.url)
  const startEl = resolveRangeStart(root, range)
  if (startEl) {
    location.tagName = startEl.tagName
    location.tagIndex = getElementIndex(root, startEl)
  } else {
    location.tagName = range.start.tagName
    location.tagIndex = range.start.tagIndex
  }
  location.textOffset = range.start.textOffset
  location.from = 'mark'
  location.storeCurrent = true
  location.suppressScroll = true
  await renderer.owner.goto(location)
  const flow = getLayoutGeometry(renderer.htmlOptions)
  if (flow.flipMode !== 'scroll') {
    return
  }
  const domRange = root
    ? contentRangeToDomRange(root.ownerDocument, root, range, htmlMarkRangeLookup)
    : null
  const scrollTarget =
    domRange && isNodeVisiblyPresent(domRange.startContainer)
      ? domRange
      : resolveHtmlMarkAnchorElement(renderer, mark)
  scrollHtmlElementIntoView(renderer, scrollTarget, flow.blockAxis)
}

const TRANSLATE_GOTO_OVERLAY_PREFIX = 'translate-goto:'

/** Pulse the original text range after jumping, without leaving a highlight. */
export const playHtmlContentRangeGotoAnimation = (
  renderer: IHtmlRenderer,
  mark: Pick<Mark, 'markId' | 'url' | 'contentRange' | 'fallbackContentRange'>,
) => {
  const root = mark.url
    ? renderer.getDocument(mark.url)?.getContentContainer()
    : undefined
  const contentRange = pickResolvableHtmlContentRange(root, mark)
  if (!contentRange || !root) {
    return
  }
  injectCssContent(root.ownerDocument, buildHtmlMarkStylesCss(), true, HTML_MARK_STYLE_ELEMENT_ID)
  const overlayId = `${TRANSLATE_GOTO_OVERLAY_PREFIX}${mark.markId}`
  removeOverlaysById(root, [overlayId], MARK_HIGHLIGHT_ID_ATTR)
  const domRange = contentRangeToDomRange(
    root.ownerDocument,
    root,
    contentRange,
    htmlMarkRangeLookup,
  )
  const fallback = resolveHtmlMarkAnchorElement(renderer, mark)
  if (!domRange) {
    if (fallback) {
      playHtmlGotoAnimation([fallback])
    }
    return
  }
  const iframe = root.ownerDocument.defaultView?.frameElement as HTMLElement | undefined
  const layer = ensureOverlayLayer(root, HTML_MARK_LAYER_CLASS, {
    relativeClass: HTML_CONTENT_RELATIVE_CLASS,
    sizeElement: iframe,
    sizeToScroll: !iframe,
  })
  const writingAxis = renderer.writingMode === 'horizontal-tb' ? 'horizontal' : 'vertical'
  const rects = clientRectsToOverlayRects(
    layer,
    rangeTextClientRects(domRange),
    writingAxis,
    layer.getBoundingClientRect(),
  )
  if (rects.length === 0) {
    if (fallback) {
      playHtmlGotoAnimation([fallback])
    }
    return
  }
  paintRects(layer, rects, {
    id: overlayId,
    className: `${HTML_MARK_MASK_CLASS} ${HTML_GOTO_ANIMATION_CLASS}`,
    idAttr: MARK_HIGHLIGHT_ID_ATTR,
  })
  const masks = Array.from(
    root.querySelectorAll(`[${MARK_HIGHLIGHT_ID_ATTR}="${CSS.escape(overlayId)}"]`),
  )
  playHtmlGotoAnimation(masks)
  window.setTimeout(() => {
    removeOverlaysById(root, [overlayId], MARK_HIGHLIGHT_ID_ATTR)
  }, HTML_GOTO_ANIMATION_MS)
}
