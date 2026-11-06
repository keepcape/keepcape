import { DROPBOX_SEARCH_PAGE_SIZE } from '../import/cloudSearchLimit'

export const DROPBOX_PAGE_SIZE = 50

export const DROPBOX_LIST_FOLDER_URL = 'https://api.dropboxapi.com/2/files/list_folder'

export const DROPBOX_LIST_FOLDER_CONTINUE_URL = 'https://api.dropboxapi.com/2/files/list_folder/continue'

export const DROPBOX_SEARCH_URL = 'https://api.dropboxapi.com/2/files/search_v2'

export const DROPBOX_SEARCH_CONTINUE_URL = 'https://api.dropboxapi.com/2/files/search/continue_v2'

export type DropboxDirectoryEntry = {
  id: string
  name: string
  isFolder: boolean
  size: number
  modifiedAt: string
  /** Parent folder of a search hit. Omitted for a normal directory row. */
  location?: string
}

export type DropboxCrumb = {
  id: string
  name: string
}

export type DropboxCrumbView =
  | { kind: 'crumb'; index: number; name: string; current: boolean }
  | { kind: 'ellipsis'; indexes: number[] }

export type DropboxFolderCache = {
  pages: DropboxDirectoryEntry[][]
  /** Cursor that loads the following page. Missing means this page is the last. */
  cursors: Array<string | undefined>
}

type DropboxItem = {
  '.tag'?: unknown
  id?: unknown
  name?: unknown
  size?: unknown
  path_display?: unknown
  client_modified?: unknown
  server_modified?: unknown
}

/** Dropbox file id or path accepted by list_folder and get_temporary_link. Root is an empty path. */
export const dropboxApiPath = (fileId: string) => {
  const id = fileId.trim()
  if (!id) {
    return ''
  }
  if (id.startsWith('id:') || id.startsWith('/')) {
    return id
  }
  return `id:${id}`
}

export const dropboxListFolderBody = (folderId: string) => ({
  path: dropboxApiPath(folderId),
  recursive: false,
  include_mounted_folders: true,
  include_non_downloadable_files: false,
  limit: DROPBOX_PAGE_SIZE,
})

/** Search the whole Dropbox. An empty path is the account root. */
export const dropboxSearchBody = (query: string) => ({
  query,
  options: {
    path: '',
    filename_only: true,
    max_results: DROPBOX_SEARCH_PAGE_SIZE,
  },
})

const dropboxParentLocation = (pathDisplay: string) => {
  const trimmed = pathDisplay.trim().replace(/^\/+/, '')
  const slash = trimmed.lastIndexOf('/')
  if (slash <= 0) {
    return ''
  }
  return trimmed.slice(0, slash)
}

const readText = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

export const mapDropboxDirectory = (
  value: unknown,
  isSupportedName: (fileName: string) => boolean,
  includeLocation = false,
): DropboxDirectoryEntry[] => {
  if (!Array.isArray(value)) {
    return []
  }
  const entries: DropboxDirectoryEntry[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') {
      continue
    }
    const item = raw as DropboxItem
    const tag = readText(item['.tag'])
    if (tag !== 'file' && tag !== 'folder') {
      continue
    }
    const id = dropboxApiPath(readText(item.id))
    const name = readText(item.name)
    if (!id || !name) {
      continue
    }
    const isFolder = tag === 'folder'
    if (!isFolder && !isSupportedName(name)) {
      continue
    }
    const size = Number(item.size)
    const entry: DropboxDirectoryEntry = {
      id,
      name,
      isFolder,
      size: !isFolder && Number.isFinite(size) && size > 0 ? size : 0,
      modifiedAt: readText(item.client_modified) || readText(item.server_modified),
    }
    if (includeLocation) {
      const location = dropboxParentLocation(readText(item.path_display))
      if (location) {
        entry.location = location
      }
    }
    entries.push(entry)
  }
  entries.sort((left, right) => {
    if (left.isFolder !== right.isFolder) {
      return left.isFolder ? -1 : 1
    }
    return left.name.localeCompare(right.name)
  })
  return entries
}

const unwrapDropboxSearchMatches = (matches: unknown) => {
  if (!Array.isArray(matches)) {
    return []
  }
  const items: unknown[] = []
  for (const match of matches) {
    if (!match || typeof match !== 'object' || !('metadata' in match)) {
      continue
    }
    const wrapper = match.metadata
    if (!wrapper || typeof wrapper !== 'object') {
      continue
    }
    const tagged = wrapper as { '.tag'?: unknown; metadata?: unknown }
    if (tagged['.tag'] === 'deleted') {
      continue
    }
    if (tagged['.tag'] === 'metadata') {
      if (tagged.metadata) {
        items.push(tagged.metadata)
      }
      continue
    }
    items.push(wrapper)
  }
  return items
}

const readDropboxCursor = (body: unknown) => {
  const hasMore = Boolean(
    body && typeof body === 'object' && 'has_more' in body && body.has_more === true,
  )
  const cursorValue =
    body && typeof body === 'object' && 'cursor' in body ? body.cursor : undefined
  return hasMore && typeof cursorValue === 'string' && cursorValue ? cursorValue : undefined
}

export const readDropboxSearchPage = (
  body: unknown,
  isSupportedName: (fileName: string) => boolean,
) => {
  const matches = body && typeof body === 'object' && 'matches' in body ? body.matches : []
  return {
    entries: mapDropboxDirectory(unwrapDropboxSearchMatches(matches), isSupportedName, true),
    cursor: readDropboxCursor(body),
  }
}

export const readDropboxListPage = (
  body: unknown,
  isSupportedName: (fileName: string) => boolean,
) => {
  const entries =
    body && typeof body === 'object' && 'entries' in body ? body.entries : []
  return {
    entries: mapDropboxDirectory(entries, isSupportedName),
    cursor: readDropboxCursor(body),
  }
}

export const collapseDropboxCrumbs = (crumbs: DropboxCrumb[]): DropboxCrumbView[] => {
  if (crumbs.length <= 3) {
    return crumbs.map((crumb, index) => ({
      kind: 'crumb',
      index,
      name: crumb.name,
      current: index === crumbs.length - 1,
    }))
  }
  const last = crumbs.length - 1
  const hidden: number[] = []
  for (let index = 1; index <= last - 2; index += 1) {
    hidden.push(index)
  }
  return [
    { kind: 'crumb', index: 0, name: crumbs[0]?.name ?? '', current: false },
    { kind: 'ellipsis', indexes: hidden },
    { kind: 'crumb', index: last - 1, name: crumbs[last - 1]?.name ?? '', current: false },
    { kind: 'crumb', index: last, name: crumbs[last]?.name ?? '', current: true },
  ]
}

export const dropboxCachedEntries = (cache: DropboxFolderCache | undefined) =>
  cache?.pages.flat() ?? []

export const dropboxHasMore = (cache: DropboxFolderCache | undefined) => {
  if (!cache || cache.pages.length === 0) {
    return true
  }
  return typeof cache.cursors[cache.pages.length - 1] === 'string'
}

/** Missing when the next request is the first page of this folder. */
export const dropboxNextCursor = (cache: DropboxFolderCache | undefined) => {
  if (!cache || cache.pages.length === 0) {
    return undefined
  }
  return cache.cursors[cache.pages.length - 1]
}

export const storeDropboxFolderPage = (
  cache: DropboxFolderCache | undefined,
  page: { entries: DropboxDirectoryEntry[]; cursor?: string },
): DropboxFolderCache => {
  const current = cache ?? { pages: [], cursors: [] }
  return {
    pages: [...current.pages, page.entries],
    cursors: [...current.cursors, page.cursor],
  }
}
