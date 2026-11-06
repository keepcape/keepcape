import type { ISearcher } from '@/services/search/ISearcher'
import type { SearchMatch } from '@/services/search/types'

export type SearchRect = {
  x: number
  y: number
  width: number
  height: number
}

export type PdfSearchMatch = SearchMatch & {
  /** 1-based page number */
  pageNumber: number
  /** 0-based match index within the page */
  pageMatchIndex: number
  /** Cached page-content-box rects for overlay painting */
  rects?: SearchRect[]
}

export type IPdfSearcher = ISearcher<PdfSearchMatch>
