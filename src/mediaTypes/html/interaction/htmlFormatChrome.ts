import type { Reader } from '@foxycape/core/kernal'
import { rendererHasPageLayout } from '@foxycape/core/mediaTypes/html/renderer/layout/applyLayoutClasses'
import { bindGesturePageTurning } from '@/mediaTypes/html/flip/HtmlGesturePageTurning'
import { bindWheelHorizontalScroll } from '@/mediaTypes/html/flip/HtmlWheelScroll'
import { isHorizontalRtlPageProgression } from '@/mediaTypes/html/flip/HtmlTouchPageTurning'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { formatNavChapterLabel } from '@/components/reader-chrome/formatNavChapterLabel'
import {
  emptyFlip,
  emptyProgress,
  type FlipAvailability,
  type ReaderProgressSnapshot,
  type TranslateFn,
} from '@/components/reader-chrome/interaction/formatChrome'
import { resolveDisplayProgressRatio } from '@/components/reader-chrome/resolveDisplayProgress'
import { mapTtsOffsetAcrossLayers, ttsScopeForLayer } from '@/mediaTypes/html/fulltext/mapTtsLayerOffset'

export const readHtmlProgress = async (
  reader: Reader,
  t: TranslateFn,
): Promise<ReaderProgressSnapshot> => {
  const renderer = reader.getRenderer()
  if (!isHtmlRenderer(renderer)) {
    return emptyProgress()
  }
  const precise = await renderer.progressTracker.getProgress(true)
  const ratio = resolveDisplayProgressRatio(precise, reader.context?.progress)
  const chapterLabel = renderer.navPointNavigator
    ? formatNavChapterLabel(await renderer.navPointNavigator.getNavPointProgress(), t)
    : ''
  const navPoint = await renderer.navPointProvider.getCurrentNavPoint()
  const percent = Math.round(ratio * 100)
  return {
    progressText: `${percent}%`,
    pagesText: chapterLabel,
    pageCountText: '',
    chapterTitle: navPoint?.title?.trim() || reader.context?.getTitle?.()?.trim() || '',
    chapterTranslatedTitle: navPoint?.translatedTitle?.trim() || '',
    scrubPercent: ratio * 100,
    scrubChapterLabel: chapterLabel,
  }
}

export const readHtmlFlipState = async (reader: Reader): Promise<FlipAvailability> => {
  const renderer = reader.getRenderer()
  if (!isHtmlRenderer(renderer)) {
    return emptyFlip()
  }
  const doc = renderer.getFirstVisibleDocument()
  if (!doc) {
    return {
      ...emptyFlip(),
      rtl: isHorizontalRtlPageProgression(renderer),
      enabled: rendererHasPageLayout(renderer.getRendererContainer()),
    }
  }
  const documents = renderer.getDocuments()
  const index = documents.indexOf(doc)
  const pageNumber = renderer.getCurrentPageNumber(doc)
  const numberOfPages = await doc.getNumberOfPages()
  let previous = false
  let next = false
  if (pageNumber >= numberOfPages) {
    previous = numberOfPages > 1
  } else if (pageNumber <= 1) {
    next = numberOfPages > 1
  } else {
    previous = true
    next = true
  }
  if (index > 0 && index < documents.length - 1) {
    previous = true
    next = true
  } else if (index === 0 && documents.length > 1) {
    next = true
  } else if (index > 0 && documents.length > 1) {
    previous = true
  }
  return {
    previous,
    next,
    rtl: isHorizontalRtlPageProgression(renderer),
    enabled: rendererHasPageLayout(renderer.getRendererContainer()),
  }
}

export const readHtmlVisibleDocUrl = (reader: Reader) => {
  const renderer = reader.getRenderer()
  if (!isHtmlRenderer(renderer)) {
    return ''
  }
  return renderer.getVisibleDocuments()[0]?.url || ''
}

export const readHtmlLanguageSample = (reader: Reader) => {
  const renderer = reader.getRenderer()
  if (!isHtmlRenderer(renderer)) {
    return ''
  }
  return renderer.getVisibleDocuments()[0]?.getContentContainer()?.textContent ?? ''
}

export const mapHtmlTtsOffset = async (
  reader: Reader,
  url: string,
  offset: number,
  fromTranslation: boolean,
  toTranslation: boolean,
) => {
  if (fromTranslation === toTranslation) {
    return offset
  }
  const renderer = reader.getRenderer()
  if (!isHtmlRenderer(renderer)) {
    return offset
  }
  const doc =
    renderer.getDocument?.(url) ??
    renderer.getVisibleDocuments?.().find((item) => item.url === url)
  const root = doc?.getContentContainer()
  if (!root) {
    return offset
  }
  return mapTtsOffsetAcrossLayers(
    root,
    offset,
    ttsScopeForLayer(fromTranslation ? 'translation' : 'original'),
    ttsScopeForLayer(toTranslation ? 'translation' : 'original'),
  )
}

export const bindHtmlInput = (reader: Reader) => {
  const renderer = reader.getRenderer()
  const htmlRenderer = isHtmlRenderer(renderer) ? renderer : undefined
  const unbindGesture = bindGesturePageTurning(htmlRenderer)
  const unbindWheel = bindWheelHorizontalScroll(htmlRenderer)
  return () => {
    unbindGesture?.()
    unbindWheel?.()
  }
}
