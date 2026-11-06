import type { Reader } from '@foxycape/core/kernal'
import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'
import { formatNavChapterLabel } from '@/components/reader-chrome/formatNavChapterLabel'
import {
  emptyFlip,
  emptyProgress,
  type FlipAvailability,
  type ReaderProgressSnapshot,
  type TranslateFn,
} from '@/components/reader-chrome/interaction/formatChrome'
import { noopBindInput } from '@/components/reader-chrome/interaction/readerClickFormat'
import { resolveDisplayProgressRatio } from '@/components/reader-chrome/resolveDisplayProgress'

export const readPdfProgress = async (
  reader: Reader,
  t: TranslateFn,
): Promise<ReaderProgressSnapshot> => {
  const renderer = reader.getRenderer()
  if (!isPdfRenderer(renderer)) {
    return emptyProgress()
  }
  const precise = await renderer.progressTracker.getProgress(true)
  const ratio = resolveDisplayProgressRatio(precise, reader.context?.progress)
  const chapterLabel = renderer.navPointNavigator
    ? formatNavChapterLabel(await renderer.navPointNavigator.getNavPointProgress(), t)
    : ''
  const navPoint = await renderer.navPointProvider.getCurrentNavPoint()
  const pageRatio = renderer.numberOfPages > 0 ? renderer.currentPage / renderer.numberOfPages : 0
  const percent = Math.round((pageRatio > 0 ? pageRatio : ratio) * 100)
  return {
    progressText: `${percent}%`,
    pagesText: chapterLabel,
    pageCountText: renderer.numberOfPages > 0 ? `${renderer.currentPage} / ${renderer.numberOfPages}` : '',
    chapterTitle: navPoint?.title?.trim() || reader.context?.getTitle?.()?.trim() || '',
    chapterTranslatedTitle: navPoint?.translatedTitle?.trim() || '',
    scrubPercent: (pageRatio > 0 ? pageRatio : ratio) * 100,
    scrubChapterLabel: chapterLabel,
  }
}

export const readPdfFlipState = async (reader: Reader): Promise<FlipAvailability> => {
  const renderer = reader.getRenderer()
  if (!isPdfRenderer(renderer)) {
    return emptyFlip()
  }
  return {
    previous: renderer.currentPage > 1,
    next: renderer.currentPage < renderer.numberOfPages,
    rtl: false,
    enabled: false,
  }
}

export const bindPdfInput = noopBindInput

export const readPdfVisibleDocUrl = () => ''

export const readPdfLanguageSample = () => ''

export const mapPdfTtsOffset = async (
  _reader: Reader,
  _url: string,
  offset: number,
) => offset
