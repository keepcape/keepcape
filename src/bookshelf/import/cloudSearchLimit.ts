export const DROPBOX_SEARCH_PAGE_SIZE = 100

export const DROPBOX_SEARCH_MAX_PAGES = 10

export const ONEDRIVE_SEARCH_PAGE_SIZE = 500

export const ONEDRIVE_SEARCH_MAX_PAGES = 2

export const BAIDU_SEARCH_PAGE_SIZE = 100

export const BAIDU_SEARCH_MAX_PAGES = 10

/** Another search request is allowed. The first page does not need a continuation token. */
export const cloudSearchCanRequest = (loadedPages: number, hasNextPage: boolean, maxPages: number) => {
  if (loadedPages >= maxPages) {
    return false
  }
  if (loadedPages <= 0) {
    return true
  }
  return hasNextPage
}
