import { BAIDU_SEARCH_PAGE_SIZE } from '../import/cloudSearchLimit'
import { assertBaiduOk } from './baiduAuth'

export const BAIDU_PAGE_SIZE = 100

export const BAIDU_LIST_ROOT = '/'

export const BAIDU_FILE_URL = 'https://pan.baidu.com/rest/2.0/xpan/file'

export const BAIDU_METAS_URL = 'https://pan.baidu.com/rest/2.0/xpan/multimedia'

export type BaiduDirectoryEntry = {
  /** Absolute path. The next list request uses this as `dir`. */
  id: string
  /** Cloud file id. Empty for a folder that did not return one. */
  fsId: string
  name: string
  isFolder: boolean
  size: number
  modifiedAt: string
  /** Parent folder of a search hit. Omitted for a normal directory row. */
  location?: string
}

export type BaiduCrumb = {
  id: string
  name: string
}

export type BaiduCrumbView =
  | { kind: 'crumb'; index: number; name: string; current: boolean }
  | { kind: 'ellipsis'; indexes: number[] }

export type BaiduFolderCache = {
  pages: BaiduDirectoryEntry[][]
  /** `start` or search page that loads the following page. Missing means this page is the last. */
  nextStarts: Array<number | undefined>
}

type BaiduItem = {
  fs_id?: unknown
  path?: unknown
  server_filename?: unknown
  size?: unknown
  server_mtime?: unknown
  isdir?: unknown
}

/** Absolute directory. Root and a blank id both list `/`. */
export const baiduDir = (dir: string) => {
  const trimmed = dir.trim()
  if (!trimmed || trimmed === BAIDU_LIST_ROOT) {
    return BAIDU_LIST_ROOT
  }
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

export const baiduListQuery = (dir: string, start: number) => ({
  method: 'list',
  dir: baiduDir(dir),
  start: Math.max(0, start),
  limit: BAIDU_PAGE_SIZE,
  order: 'name',
  desc: 0,
  folder: 0,
  web: 0,
})

/** Search the whole drive. `page` starts at 1. */
export const baiduSearchQuery = (key: string, page: number) => ({
  method: 'search',
  key,
  dir: BAIDU_LIST_ROOT,
  recursion: 1,
  page: Math.max(1, page),
  num: BAIDU_SEARCH_PAGE_SIZE,
  web: 0,
})

const withQuery = (endpoint: string, accessToken: string, query: Record<string, string | number>) => {
  const url = new URL(endpoint)
  for (const [key, value] of Object.entries(query)) {
    url.searchParams.set(key, String(value))
  }
  url.searchParams.set('access_token', accessToken)
  return url.toString()
}

export const baiduListUrl = (accessToken: string, dir: string, start: number) =>
  withQuery(BAIDU_FILE_URL, accessToken, baiduListQuery(dir, start))

export const baiduSearchUrl = (accessToken: string, key: string, page: number) =>
  withQuery(BAIDU_FILE_URL, accessToken, baiduSearchQuery(key, page))

/** `fsids` is a JSON array. The id stays a digit string so values past 2^53 are not rounded. */
export const baiduFsidsParam = (fsId: string) => {
  const id = fsId.trim()
  if (!/^\d+$/.test(id)) {
    return ''
  }
  return `[${id}]`
}

export const baiduFileMetasUrl = (accessToken: string, fsId: string) => {
  const fsids = baiduFsidsParam(fsId)
  if (!fsids) {
    return ''
  }
  return withQuery(BAIDU_METAS_URL, accessToken, {
    method: 'filemetas',
    fsids,
    dlink: 1,
  })
}

export const baiduDownloadUrl = (dlink: string, accessToken: string) => {
  const url = new URL(dlink)
  url.searchParams.set('access_token', accessToken)
  return url.toString()
}

/**
 * `JSON.parse` rounds `fs_id` integers past `Number.MAX_SAFE_INTEGER`.
 * Keep those values as strings before parsing.
 */
export const parseBaiduJson = (text: string): unknown => {
  const preserved = text.replace(/"fs_id"\s*:\s*(\d{16,})/g, '"fs_id":"$1"')
  return JSON.parse(preserved) as unknown
}

const readText = (value: unknown) => (typeof value === 'string' ? value.trim() : '')

const readFsId = (value: unknown) => {
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    return value.trim()
  }
  if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) {
    return String(value)
  }
  return ''
}

const modifiedAtFromSeconds = (value: unknown) => {
  const seconds = Number(value)
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return ''
  }
  return new Date(seconds * 1000).toISOString()
}

const parentLocation = (filePath: string) => {
  const trimmed = filePath.trim().replace(/^\/+/, '')
  const slash = trimmed.lastIndexOf('/')
  if (slash <= 0) {
    return ''
  }
  return trimmed.slice(0, slash)
}

const fileNameFromPath = (filePath: string) => {
  const trimmed = filePath.trim().replace(/\/+$/, '')
  const slash = trimmed.lastIndexOf('/')
  return slash >= 0 ? trimmed.slice(slash + 1) : trimmed
}

const readBaiduList = (body: unknown): unknown[] => {
  if (!body || typeof body !== 'object') {
    return []
  }
  if ('list' in body && Array.isArray(body.list)) {
    return body.list
  }
  if ('data' in body && body.data && typeof body.data === 'object' && 'list' in body.data) {
    const nested = body.data.list
    return Array.isArray(nested) ? nested : []
  }
  return []
}

export const mapBaiduDirectory = (
  value: unknown,
  isSupportedName: (fileName: string) => boolean,
  includeLocation = false,
): BaiduDirectoryEntry[] => {
  if (!Array.isArray(value)) {
    return []
  }
  const entries: BaiduDirectoryEntry[] = []
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') {
      continue
    }
    const item = raw as BaiduItem
    const isFolder = Number(item.isdir) === 1
    const filePath = readText(item.path)
    const name = readText(item.server_filename) || fileNameFromPath(filePath)
    const fsId = readFsId(item.fs_id)
    if (!filePath || !name) {
      continue
    }
    if (!isFolder && (!fsId || !isSupportedName(name))) {
      continue
    }
    const size = Number(item.size)
    const entry: BaiduDirectoryEntry = {
      id: filePath,
      fsId,
      name,
      isFolder,
      size: !isFolder && Number.isFinite(size) && size > 0 ? size : 0,
      modifiedAt: modifiedAtFromSeconds(item.server_mtime),
    }
    if (includeLocation) {
      const location = parentLocation(filePath)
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

const pageAfter = (rawCount: number, pageSize: number, next: number) =>
  rawCount >= pageSize ? next : undefined

export const readBaiduListPage = (
  body: unknown,
  isSupportedName: (fileName: string) => boolean,
  start: number,
) => {
  assertBaiduOk(body)
  const list = readBaiduList(body)
  return {
    entries: mapBaiduDirectory(list, isSupportedName),
    nextStart: pageAfter(list.length, BAIDU_PAGE_SIZE, Math.max(0, start) + list.length),
  }
}

export const readBaiduSearchPage = (
  body: unknown,
  isSupportedName: (fileName: string) => boolean,
  page: number,
) => {
  assertBaiduOk(body)
  const list = readBaiduList(body)
  return {
    entries: mapBaiduDirectory(list, isSupportedName, true),
    nextStart: pageAfter(list.length, BAIDU_SEARCH_PAGE_SIZE, Math.max(1, page) + 1),
  }
}

export const readBaiduDlink = (body: unknown) => {
  assertBaiduOk(body)
  const list = readBaiduList(body)
  const first = list.find((item) => item && typeof item === 'object' && 'dlink' in item)
  if (!first || typeof first !== 'object' || !('dlink' in first)) {
    return ''
  }
  return readText(first.dlink)
}

export const collapseBaiduCrumbs = (crumbs: BaiduCrumb[]): BaiduCrumbView[] => {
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

export const baiduCachedEntries = (cache: BaiduFolderCache | undefined) => cache?.pages.flat() ?? []

export const baiduHasMore = (cache: BaiduFolderCache | undefined) => {
  if (!cache || cache.pages.length === 0) {
    return true
  }
  return typeof cache.nextStarts[cache.pages.length - 1] === 'number'
}

/** Missing when the next request is the first page of this folder. */
export const baiduNextStart = (cache: BaiduFolderCache | undefined) => {
  if (!cache || cache.pages.length === 0) {
    return undefined
  }
  return cache.nextStarts[cache.pages.length - 1]
}

export const storeBaiduFolderPage = (
  cache: BaiduFolderCache | undefined,
  page: { entries: BaiduDirectoryEntry[]; nextStart?: number },
): BaiduFolderCache => {
  const current = cache ?? { pages: [], nextStarts: [] }
  return {
    pages: [...current.pages, page.entries],
    nextStarts: [...current.nextStarts, page.nextStart],
  }
}
