import type { IDisposable } from '@foxycape/core/kernal'
import type {
  KeywordDescriptor,
  SearchMatch,
  SearchMatchOptions,
  SearchRequest,
  SearchResult,
} from './types'

export interface ISearcher<T extends SearchMatch = SearchMatch> extends IDisposable {
  search(request: SearchRequest): Promise<SearchResult<T>>
  getResult(): SearchResult<T>
  getOptions(): SearchMatchOptions
  setOptions(options: Partial<SearchMatchOptions>): void
  goto(item: T): Promise<void>
  gotoNext(): Promise<void>
  gotoPrevious(): Promise<void>
  highlightActive(itemIdOrIndex: string | number, scrollIntoView?: boolean): Promise<void>
  ensureShowText(item: T): Promise<string>
  removeAll(reset: boolean): Promise<void>
  getSearchKeywords(): Promise<KeywordDescriptor[]>
  removeSearchKeyword(keyword: string): Promise<void>
}
