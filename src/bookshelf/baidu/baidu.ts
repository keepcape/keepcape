import { openHttpByteSource } from '@foxycape/core/kernal/io/HttpByteSource'
import { OauthAuthorizeParameters } from '@/account/IPassport'
import { computeMd5 } from '@/crypto/MD5'
import { getHostContext, hasHostContext } from '@/hostContext'
import { simpleIdFromByteSource } from '@/mediaTypes/simpleIdSample'
import { resourceExtensions } from '../bookExtensions'
import { getBookExtension } from '../chooseBookFiles'
import {
  baiduDownloadUrl,
  baiduFileMetasUrl,
  baiduListUrl,
  baiduSearchUrl,
  parseBaiduJson,
  readBaiduDlink,
  readBaiduListPage,
  readBaiduSearchPage,
} from './baiduBrowse'
import { BaiduAuthError, baiduAccessToken, isBaiduUnauthorized } from './baiduAuth'

export type BaiduPickedFile = {
  id: string
  name: string
  size: number
}

export type BaiduConnectResult = 'ready' | 'need-login' | 'auth-failed'

export type BaiduMaterial = {
  simpleId: string
  handle: string
  fileName: string
  extension: string
  size: number
  customFileId: string
}

export const baiduShelfHandle = (fsId: string) =>
  `https://pan.baidu.com/rest/2.0/xpan/multimedia#${encodeURIComponent(fsId)}`

export const isSupportedBaiduName = (fileName: string, extensions = resourceExtensions()) => {
  const extension = getBookExtension(fileName).toLowerCase()
  if (!extension) {
    return false
  }
  return extensions.some((item) => item.toLowerCase() === extension)
}

const authorizeBaidu = async () => {
  if (!hasHostContext()) {
    return false
  }
  const { passport } = getHostContext()
  return new Promise<boolean>((resolve) => {
    void passport
      .login(new OauthAuthorizeParameters('Baidu', true), {
        success: async () => resolve(true),
        failed: async () => resolve(false),
      })
      .catch(() => resolve(false))
  })
}

/** `force` starts a new Baidu Netdisk consent. */
export const connectBaidu = async (force = false): Promise<BaiduConnectResult> => {
  if (!force) {
    const existing = await baiduAccessToken()
    if (existing) {
      return 'ready'
    }
  }
  const authorized = await authorizeBaidu()
  if (!authorized) {
    return 'auth-failed'
  }
  const accessToken = await baiduAccessToken(true)
  return accessToken ? 'ready' : 'auth-failed'
}

const readBaiduBody = async (response: Response) => {
  const text = await response.text()
  if (!text.trim()) {
    return undefined
  }
  try {
    return parseBaiduJson(text)
  } catch {
    return undefined
  }
}

const throwIfBaiduFailed = (response: Response, body: unknown) => {
  if (response.status === 401) {
    const error = new Error('Unauthorized! status: 401')
    throw error
  }
  if (!response.ok) {
    throw new Error(`HTTP error! status: ${response.status}`)
  }
  if (body === undefined) {
    throw new Error('Could not read Baidu Netdisk')
  }
}

const withAccessToken = async <T>(run: (accessToken: string) => Promise<T>) => {
  const accessToken = await baiduAccessToken()
  if (!accessToken) {
    throw new BaiduAuthError()
  }
  try {
    return await run(accessToken)
  } catch (error) {
    if (!isBaiduUnauthorized(error)) {
      throw error
    }
    const refreshed = await baiduAccessToken(true)
    if (!refreshed) {
      throw new BaiduAuthError()
    }
    return run(refreshed)
  }
}

const fetchDirectory = async (
  dir: string,
  start: number,
  accessToken: string,
  signal: AbortSignal | undefined,
  extensions: string[],
) => {
  const response = await fetch(baiduListUrl(accessToken, dir, start), { method: 'GET', signal })
  const body = await readBaiduBody(response)
  throwIfBaiduFailed(response, body)
  return readBaiduListPage(body, (name) => isSupportedBaiduName(name, extensions), start)
}

const fetchSearch = async (
  key: string,
  page: number,
  accessToken: string,
  signal: AbortSignal | undefined,
  extensions: string[],
) => {
  const response = await fetch(baiduSearchUrl(accessToken, key, page), { method: 'GET', signal })
  const body = await readBaiduBody(response)
  throwIfBaiduFailed(response, body)
  return readBaiduSearchPage(body, (name) => isSupportedBaiduName(name, extensions), page)
}

/** `start` is the next unfiltered offset. The first page uses `0`. */
export const listBaiduDirectory = async (
  dir: string,
  start = 0,
  signal?: AbortSignal,
  extensions = resourceExtensions(),
) => withAccessToken((accessToken) => fetchDirectory(dir, start, accessToken, signal, extensions))

/** `page` starts at 1. The search covers the whole drive. */
export const searchBaidu = async (
  key: string,
  page = 1,
  signal?: AbortSignal,
  extensions = resourceExtensions(),
) => withAccessToken((accessToken) => fetchSearch(key, page, accessToken, signal, extensions))

export const fetchBaiduDlink = async (fsId: string, accessToken: string) => {
  const url = baiduFileMetasUrl(accessToken, fsId)
  if (!url) {
    throw new Error('Could not download from Baidu Netdisk')
  }
  const response = await fetch(url, { method: 'GET' })
  const body = await readBaiduBody(response)
  throwIfBaiduFailed(response, body)
  const dlink = readBaiduDlink(body)
  if (!dlink) {
    throw new Error('Could not download from Baidu Netdisk')
  }
  return baiduDownloadUrl(dlink, accessToken)
}

export const baiduTemporaryLink = async (fsId: string) =>
  withAccessToken((accessToken) => fetchBaiduDlink(fsId, accessToken))

const md5OfBlob = async (blob: Blob) => {
  const worker = hasHostContext() ? getHostContext().globalWorker : undefined
  if (worker) {
    return worker.computeMd5(blob)
  }
  return computeMd5(blob)
}

export const materializeBaiduFile = async (file: BaiduPickedFile): Promise<BaiduMaterial> => {
  if (!hasHostContext()) {
    throw new Error('Could not download from Baidu Netdisk')
  }
  const extension = getBookExtension(file.name)
  const handle = baiduShelfHandle(file.id)
  const sampled = await withAccessToken(async (accessToken) => {
    const link = await fetchBaiduDlink(file.id, accessToken)
    const source = await openHttpByteSource(getHostContext().httpClient, link)
    try {
      const simpleId = await simpleIdFromByteSource(source, md5OfBlob)
      return { simpleId, size: source.size }
    } finally {
      await source.close()
    }
  })
  return {
    simpleId: sampled.simpleId,
    handle,
    fileName: file.name,
    extension,
    size: sampled.size > 0 ? sampled.size : file.size,
    customFileId: file.id,
  }
}
