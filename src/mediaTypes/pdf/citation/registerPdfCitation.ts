import { FileLocation, type Reader } from '@foxycape/core/kernal'
import type { IPdfRenderer } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfRenderer'
import { buildPdfXyzDestAtTextOffset } from '@foxycape/core/mediaTypes/pdf/shared/text/pageText'
import { registerCitationGoto } from '@/reader-api/citationGoto'
import { isImageCitation } from '@/storage/models/citation'
import type { DocumentCitation } from '@/storage/models/citation'
import { isPdfRenderer } from '@/mediaTypes/pdf/isPdfRenderer'
import { waitForPageRendered } from '@/mediaTypes/pdf/marker/PdfGotoAnimation'
import { playPdfRangeGotoAnimation } from '@/mediaTypes/pdf/marker/pdfMarkLocation'
import {
  charOffsetsToRange,
  remapOffsetsToLiveText,
  resolveRangeAnchorElement,
} from '@/text/liveTextRange'

/** 1-based PDF page: explicit pageNumber, else spine fileIndex + 1, else digits in url. */
export const resolveCitationPageNumber = (
  citation: Pick<DocumentCitation, 'pageNumber' | 'fileIndex' | 'url'>,
  resolvedUrl?: string,
) => {
  if (citation.pageNumber && citation.pageNumber > 0) {
    return citation.pageNumber
  }
  if (citation.fileIndex != null && citation.fileIndex >= 0) {
    return citation.fileIndex + 1
  }
  const fromUrl = Number.parseInt(resolvedUrl || citation.url || '', 10)
  return Number.isFinite(fromUrl) && fromUrl >= 1 ? fromUrl : undefined
}

export const buildPdfCitationLocation = (
  citation: Pick<DocumentCitation, 'pageNumber' | 'fileIndex' | 'url' | 'snippet'>,
  resolvedUrl?: string,
) => {
  const pageNumber = resolveCitationPageNumber(citation, resolvedUrl)
  if (!pageNumber) {
    return undefined
  }
  const location = new FileLocation(resolvedUrl || citation.url || `${pageNumber}.pdf`, pageNumber, 'page')
  location.current = pageNumber
  location.from = 'search'
  location.storeCurrent = true
  location.scrollIntoViewIfNeeded = true
  location.text = citation.snippet
  return location
}

const getPdfPageEl = (renderer: IPdfRenderer, pageNumber: number) =>
  renderer.getPageView(pageNumber)?.div

const hasPdfPageText = (pageEl: HTMLElement | undefined) =>
  !!pageEl && (pageEl.textContent?.trim().length ?? 0) > 0

const waitForPdfPageText = async (renderer: IPdfRenderer, pageNumber: number, timeoutMs = 2500) => {
  await waitForPageRendered(renderer, pageNumber, timeoutMs)
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const pageEl = getPdfPageEl(renderer, pageNumber)
    if (hasPdfPageText(pageEl)) {
      return pageEl
    }
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 40)
    })
  }
  return getPdfPageEl(renderer, pageNumber)
}

const highlightPdfCitation = (
  renderer: IPdfRenderer,
  citation: DocumentCitation,
  pageNumber: number,
  pageEl: HTMLElement,
  scroll: boolean,
) => {
  const start = Math.max(0, citation.startTextOffset ?? 0)
  const end = Math.max(start, citation.endTextOffset ?? start)
  const mapped = remapOffsetsToLiveText(
    pageEl.textContent ?? '',
    start,
    Math.max(1, end - start),
    citation.snippet,
  )
  const range = charOffsetsToRange(pageEl, mapped.start, Math.max(1, mapped.length))
  playPdfRangeGotoAnimation(renderer, {
    markId: `cite-${citation.id}`,
    pageNumber,
    range,
    fallback: range ? resolveRangeAnchorElement(range) : pageEl,
    scroll,
  })
}

export const gotoPdfCitation = async (
  reader: Reader,
  citation: DocumentCitation,
  url?: string,
): Promise<boolean> => {
  const location = buildPdfCitationLocation(citation, url)
  if (!location) {
    return false
  }
  const pageNumber = location.current ?? 0
  const renderer = reader.getRenderer()
  const imageLocated = isImageCitation(citation)
  if (!isPdfRenderer(renderer) || pageNumber < 1) {
    if (citation.pdfDest) {
      location.pdfDest = citation.pdfDest
    }
    if (citation.tagName) {
      location.tagName = citation.tagName
      location.tagIndex = citation.tagIndex
    }
    await reader.goto(location)
    return true
  }
  if (citation.pdfDest) {
    location.pdfDest = citation.pdfDest
  } else if (!imageLocated) {
    const page = await renderer.getPdfPage(pageNumber)
    if (page) {
      location.pdfDest = await buildPdfXyzDestAtTextOffset(
        page,
        citation.startTextOffset ?? 0,
        citation.snippet,
      )
    }
  }
  if (citation.tagName) {
    location.tagName = citation.tagName
    location.tagIndex = citation.tagIndex
  }
  if (imageLocated) {
    location.offsetTop = 10
    location.precise = true
  }
  const hasDest = !!location.pdfDest
  await reader.goto(location)
  if (!imageLocated) {
    const pageEl = await waitForPdfPageText(renderer, pageNumber)
    if (pageEl) {
      highlightPdfCitation(renderer, citation, pageNumber, pageEl, !hasDest)
    }
  }
  return true
}

let registered = false

export const registerPdfCitationGoto = () => {
  if (registered) {
    return
  }
  registered = true
  registerCitationGoto<DocumentCitation>({
    supports: (reader) => isPdfRenderer(reader.getRenderer()),
    goto: (reader, citation, url) => gotoPdfCitation(reader, citation, url),
  })
}
