export type { ISearcher } from './ISearcher'
export { createSearcher, registerSearcherFactory } from './createSearcher'
export type { CreateSearcherOptions, SearcherFactory, SearcherFactoryContext } from './createSearcher'
export { SearchShortcutController, isFindShortcut, isShortcutFormField } from './SearchShortcutController'
export { DEFAULT_MAX_SEARCH_COUNT, SEARCH_TYPE } from './types'
export type {
  KeywordDescriptor,
  SearchMatch,
  SearchMatchOptions,
  SearchRequest,
  SearchResult,
} from './types'
