import { matchesSelectedFolder } from './folderTree'
import { matchesReadStatus } from './readStatus'
import { isUnsyncedResource } from './syncStatus'
import type { BookshelfItem, BookshelfShelfFilter } from './types'

export const matchesShelfFilter = (resource: BookshelfItem, filter: BookshelfShelfFilter) => {
  if (filter === 'synced') {
    return !isUnsyncedResource(resource)
  }
  if (filter === 'unsynced') {
    return isUnsyncedResource(resource)
  }
  return matchesReadStatus(resource, filter)
}

export const matchesBookshelfKeyword = (resource: BookshelfItem, keyword: string) => {
  const needle = keyword.trim().toLowerCase()
  if (!needle) {
    return true
  }
  const fileName = resource.fileName?.toLowerCase() ?? ''
  const title = resource.title?.toLowerCase() ?? ''
  const author = resource.author?.toLowerCase() ?? ''
  return fileName.includes(needle) || title.includes(needle) || author.includes(needle)
}

export const matchesPreFolderFilters = (
  resource: BookshelfItem,
  keyword: string,
  shelfFilter: BookshelfShelfFilter,
) => {
  if (!matchesBookshelfKeyword(resource, keyword)) {
    return false
  }
  return matchesShelfFilter(resource, shelfFilter)
}

export const filterBookshelfResources = (
  resources: readonly BookshelfItem[],
  keyword: string,
  shelfFilter: BookshelfShelfFilter,
  selectedFolderId: string,
  descendantIds: ReadonlySet<string>,
) =>
  resources.filter(
    (item) =>
      matchesPreFolderFilters(item, keyword, shelfFilter) &&
      matchesSelectedFolder(item, selectedFolderId, descendantIds),
  )
