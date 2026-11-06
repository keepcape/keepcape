export interface SearchMatchOptions {
  caseSensitive: boolean
  matchDiacritics: boolean
  entireWord: boolean
}

export interface SearchRequest extends SearchMatchOptions {
  query: string
  /** Max matches to keep (default 1000) */
  maxSearchCount?: number
}

export interface SearchMatch {
  id: string
  /** 0-based global index among flattened matches */
  index: number
  /** Character offset in the media-specific text space */
  start: number
  /** Match length in that text space */
  length: number
  /** Lazily built HTML snippet for the result list */
  showText?: string
}

export interface SearchResult<T extends SearchMatch = SearchMatch> {
  keyword: string
  finished: boolean
  total: number
  index: number
  items: T[]
}

export interface KeywordDescriptor {
  keyword: string
  resultCount?: number
  createdAt: number
}

export const DEFAULT_MAX_SEARCH_COUNT = 1000
export const DEFAULT_KEYWORD_STORE_COUNT = 20
export const SEARCH_KEYWORDS_TABLE = 'search-keywords'
export const SEARCH_TYPE = 'search'
