export type DocumentCitation = {
  id: string
  simpleId: string
  resourceTitle: string
  url?: string
  fileIndex?: number
  pageNumber?: number
  startTextOffset?: number
  endTextOffset?: number
  snippet?: string
  navPointTitle?: string
  /** TOC entry href, such as `chapter.xhtml#anchor`. Distinct from the spine {@link url}. */
  navUrl?: string
  /** Element name used to jump back to a quoted image. */
  tagName?: string
  /** Element index used with {@link tagName} to jump back to a quoted image. */
  tagIndex?: number
  /** PDF destination for a quoted image, same shape as the image viewer uses. */
  pdfDest?: string
}

/** A book image location. Unlike a text selection, it does not need a snippet. */
export const createImageCitation = (input: {
  simpleId: string
  resourceTitle?: string
  url?: string
  pageNumber?: number
  tagName?: string
  tagIndex?: number
  pdfDest?: string
  navPointTitle?: string
  navUrl?: string
}): DocumentCitation | undefined => {
  if (!input.simpleId) {
    return undefined
  }
  const url = input.url?.trim() || undefined
  const tagName = input.tagName?.trim() || undefined
  const pdfDest = input.pdfDest?.trim() || undefined
  const pageNumber = input.pageNumber && input.pageNumber > 0 ? input.pageNumber : undefined
  if (!url && !tagName && !pdfDest && !pageNumber) {
    return undefined
  }
  return {
    id: '1',
    simpleId: input.simpleId,
    resourceTitle: input.resourceTitle ?? '',
    url,
    pageNumber,
    tagName,
    tagIndex: input.tagIndex,
    pdfDest,
    navPointTitle: input.navPointTitle,
    navUrl: input.navUrl?.trim() || undefined,
  }
}

export const isImageCitation = (
  citation: Pick<DocumentCitation, 'snippet' | 'tagName' | 'pdfDest' | 'pageNumber' | 'url'> | undefined,
) => {
  if (!citation || citation.snippet?.trim()) {
    return false
  }
  return !!(citation.tagName || citation.pdfDest || (citation.pageNumber && citation.pageNumber > 0) || citation.url)
}
