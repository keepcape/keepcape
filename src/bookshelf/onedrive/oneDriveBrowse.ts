import { ONEDRIVE_SEARCH_PAGE_SIZE } from '../import/cloudSearchLimit'

export const ONE_DRIVE_PAGE_SIZE = 50

const directorySelect = 'id,name,size,folder,file,lastModifiedDateTime'

export type OneDriveDirectoryEntry = {
  id: string
  name: string
  isFolder: boolean
  size: number
  modifiedAt: string
  /** Parent folder of a search hit. Omitted for a normal directory row. */
  location?: string
}

export type OneDriveCrumb = {
  id: string
  name: string
}

export type OneDriveCrumbView =
  | { kind: 'crumb'; index: number; name: string; current: boolean }
  | { kind: 'ellipsis'; indexes: number[] }

export type OneDriveFolderCache = {
  pages: OneDriveDirectoryEntry[][]
  /** URL that loads the following page. Missing means this page is the last. */
  nextLinks: Array<string | undefined>
}

type GraphItem = {
  id?: unknown
  name?: unknown
  size?: unknown
  folder?: unknown
  file?: unknown
  lastModifiedDateTime?: unknown
  parentReference?: unknown
}

export const oneDriveChildrenUrl = (folderId: string) => {
  const path = folderId
    ? `/me/drive/items/${encodeURIComponent(folderId)}/children`
    : '/me/drive/root/children'
  const query = `$top=${ONE_DRIVE_PAGE_SIZE}&$select=${directorySelect}`
  return `https://graph.microsoft.com/v1.0${path}?${query}`
}

/** Search the whole drive. A quote in the query is doubled for OData. */
export const oneDriveSearchUrl = (query: string) => {
  const escaped = encodeURIComponent(query.replace(/'/g, "''"))
  const select = `${directorySelect},parentReference`
  return `https://graph.microsoft.com/v1.0/me/drive/root/search(q='${escaped}')?$top=${ONEDRIVE_SEARCH_PAGE_SIZE}&$select=${select}`
}

const oneDriveLocation = (parent: unknown) => {
  if (!parent || typeof parent !== 'object') {
    return ''
  }
  const record = parent as { path?: unknown; name?: unknown }
  const path = readText(record.path)
  const marker = 'root:'
  const markerIndex = path.indexOf(marker)
  if (markerIndex >= 0) {
    return path.slice(markerIndex + marker.length).replace(/^\/+/, '')
  }
  return readText(record.name)
}

const isFolderItem = (item: GraphItem) => item.folder != null && item.file == null

const readText = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

export const matchesOneDriveSearchQuery = (entry: OneDriveDirectoryEntry, query: string) => {
  const needle = query.trim().toLowerCase()
  if (!needle) {
    return false
  }
  if (entry.name.toLowerCase().includes(needle)) {
    return true
  }
  return (entry.location ?? '').toLowerCase().includes(needle)
}

export const mapOneDriveDirectory = (
  value: unknown,
  isSupportedName: (fileName: string) => boolean,
  keepOrder = false,
): OneDriveDirectoryEntry[] => {
  if (!Array.isArray(value)) {
    return []
  }
  const entries: OneDriveDirectoryEntry[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') {
      continue
    }
    const item = raw as GraphItem
    const id = readText(item.id)
    const name = readText(item.name)
    if (!id || !name) {
      continue
    }
    const isFolder = isFolderItem(item)
    if (!isFolder && !isSupportedName(name)) {
      continue
    }
    const size = Number(item.size)
    const entry: OneDriveDirectoryEntry = {
      id,
      name,
      isFolder,
      size: !isFolder && Number.isFinite(size) && size > 0 ? size : 0,
      modifiedAt: readText(item.lastModifiedDateTime),
    }
    const location = oneDriveLocation(item.parentReference)
    if (location) {
      entry.location = location
    }
    entries.push(entry)
  }
  if (keepOrder) {
    return entries
  }
  entries.sort((left, right) => {
    if (left.isFolder !== right.isFolder) {
      return left.isFolder ? -1 : 1
    }
    return left.name.localeCompare(right.name)
  })
  return entries
}

export const collapseOneDriveCrumbs = (crumbs: OneDriveCrumb[]): OneDriveCrumbView[] => {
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

export const oneDriveCachedEntries = (cache: OneDriveFolderCache | undefined) =>
  cache?.pages.flat() ?? []

export const oneDriveHasMore = (cache: OneDriveFolderCache | undefined) => {
  if (!cache || cache.pages.length === 0) {
    return true
  }
  return typeof cache.nextLinks[cache.pages.length - 1] === 'string'
}

export const oneDriveNextPageUrl = (folderId: string, cache: OneDriveFolderCache | undefined) => {
  if (!cache || cache.pages.length === 0) {
    return oneDriveChildrenUrl(folderId)
  }
  return cache.nextLinks[cache.pages.length - 1]
}

export const storeOneDriveFolderPage = (
  cache: OneDriveFolderCache | undefined,
  page: { entries: OneDriveDirectoryEntry[]; nextLink?: string },
): OneDriveFolderCache => {
  const current = cache ?? { pages: [], nextLinks: [] }
  return {
    pages: [...current.pages, page.entries],
    nextLinks: [...current.nextLinks, page.nextLink],
  }
}
