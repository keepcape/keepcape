import type { ISearcher } from '@/services/search/ISearcher'
import type { SearchMatch } from '@/services/search/types'

export type HtmlSearchMatch = SearchMatch & {
  url: string
  /** 0~1 offset within the chapter text */
  currentPercentage?: number
}

export type IHtmlSearcher = ISearcher<HtmlSearchMatch>
