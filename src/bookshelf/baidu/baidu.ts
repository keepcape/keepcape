import { getExtension } from '@foxycape/core/kernal/common/path'
import { openHttpByteSource } from '@foxycape/core/kernal/io/HttpByteSource'
import type { IDevice, ILocale } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { computeMd5 } from '@/crypto/MD5'
import { baiduRangeError } from '@/fileVisitor/rangedDownload'
import { simpleIdFromByteSource } from '@/fileVisitor/simpleIdSample'
import { provisionalRemoteMaterial } from '@/resource'
import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'
import type { INetdisk, NetdiskEntry, NetdiskListInput, NetdiskPage } from '@/netdisk/INetdisk'
import type { INetdiskAuthorize } from '@/netdisk/INetdiskAuthorize'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import { abortControllerFrom, isNativeHost } from '../import/nativeNetdisk'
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

export type BaiduMaterial = {
  simpleId: string
  handle: string
  fileName: string
  extension: string
  size: number
  customFileId: string
}

/** Baidu rejects a request whose User-Agent is not `pan.baidu.com`. */
export const BAIDU_NETDISK_USER_AGENT = 'pan.baidu.com'

export type BaiduNetdiskDeps = {
  credentials: INetdiskCredentials
  authorize: INetdiskAuthorize
  httpClient: IHttpClient
  device: IDevice
  locale: ILocale
  worker: Pick<IGlobalWorker, 'computeMd5'>
}

/** Native file download for a Baidu dlink. The token already sits on the URL. */
export const nativeBaiduDownloadOptions = (device?: Parameters<typeof isNativeHost>[0]) =>
  isNativeHost(device)
    ? {
        requireCORSProxy: true as const,
        authorizationKey: 'User-Agent',
        authorizationValue: BAIDU_NETDISK_USER_AGENT,
      }
    : {}

export const baiduShelfHandle = (fsId: string) =>
  `https://pan.baidu.com/rest/2.0/xpan/multimedia#${encodeURIComponent(fsId)}`

export const isSupportedBaiduName = (fileName: string, extensions = formatCatalogExtensions()) => {
  const extension = getExtension(fileName, true) || ''
  if (!extension) {
    return false
  }
  return extensions.some((item) => item.toLowerCase() === extension)
}

const toEntry = (entry: {
  id: string
  fsId: string
  name: string
  isFolder: boolean
  size: number
  modifiedAt: string
  location?: string
}): NetdiskEntry => ({
  id: entry.id,
  name: entry.name,
  isFolder: entry.isFolder,
  size: entry.size,
  modifiedAt: entry.modifiedAt,
  location: entry.location,
  fsId: entry.fsId,
})

export const createBaiduNetdisk = (deps: BaiduNetdiskDeps): INetdisk => {
  const authorizeBaidu = async () =>
    new Promise<boolean>((resolve) => {
      void deps.authorize
        .authorize('Baidu', {
          success: async () => resolve(true),
          failed: async () => resolve(false),
        })
        .catch(() => resolve(false))
    })

  const connect = async (force = false) => {
    if (!force) {
      const existing = await baiduAccessToken(deps.credentials)
      if (existing) {
        return 'ready' as const
      }
    }
    const authorized = await authorizeBaidu()
    if (!authorized) {
      return 'auth-failed' as const
    }
    const accessToken = await baiduAccessToken(deps.credentials, true)
    return accessToken ? ('ready' as const) : ('auth-failed' as const)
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
      throw new Error('Unauthorized! status: 401')
    }
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }
    if (body === undefined) {
      throw new Error('Could not read Baidu Netdisk')
    }
  }

  const withAccessToken = async <T>(run: (accessToken: string) => Promise<T>) => {
    const accessToken = await baiduAccessToken(deps.credentials)
    if (!accessToken) {
      throw new BaiduAuthError()
    }
    try {
      return await run(accessToken)
    } catch (error) {
      if (!isBaiduUnauthorized(error)) {
        throw error
      }
      const refreshed = await baiduAccessToken(deps.credentials, true)
      if (!refreshed) {
        throw new BaiduAuthError()
      }
      return run(refreshed)
    }
  }

  const readBaiduPayload = async (url: string, signal?: AbortSignal) => {
    if (isNativeHost(deps.device)) {
      const payload = await deps.httpClient.get(url, {
        responseType: 'text',
        headers: { 'User-Agent': BAIDU_NETDISK_USER_AGENT },
        abortController: abortControllerFrom(signal),
        requireCORSProxy: true,
      })
      if (typeof payload === 'string') {
        if (!payload.trim()) {
          throw new Error('Could not read Baidu Netdisk')
        }
        try {
          return parseBaiduJson(payload)
        } catch {
          throw new Error('Could not read Baidu Netdisk')
        }
      }
      if (payload && typeof payload === 'object') {
        return payload
      }
      throw new Error('Could not read Baidu Netdisk')
    }
    const response = await fetch(url, { method: 'GET', signal })
    const body = await readBaiduBody(response)
    throwIfBaiduFailed(response, body)
    return body
  }

  const fetchDirectory = async (
    dir: string,
    start: number,
    accessToken: string,
    signal: AbortSignal | undefined,
    extensions: string[],
  ) => {
    const body = await readBaiduPayload(baiduListUrl(accessToken, dir, start), signal)
    return readBaiduListPage(body, (name) => isSupportedBaiduName(name, extensions), start)
  }

  const fetchSearch = async (
    key: string,
    page: number,
    accessToken: string,
    signal: AbortSignal | undefined,
    extensions: string[],
  ) => {
    const body = await readBaiduPayload(baiduSearchUrl(accessToken, key, page), signal)
    return readBaiduSearchPage(body, (name) => isSupportedBaiduName(name, extensions), page)
  }

  const listDirectory = async (dir: string, start = 0, signal?: AbortSignal) =>
    withAccessToken((accessToken) => fetchDirectory(dir, start, accessToken, signal, formatCatalogExtensions()))

  const search = async (key: string, page = 1, signal?: AbortSignal) =>
    withAccessToken((accessToken) => fetchSearch(key, page, accessToken, signal, formatCatalogExtensions()))

  const fetchBaiduDlink = async (fsId: string, accessToken: string) => {
    const url = baiduFileMetasUrl(accessToken, fsId)
    if (!url) {
      throw new Error('Could not download from Baidu Netdisk')
    }
    const body = await readBaiduPayload(url)
    const dlink = readBaiduDlink(body)
    if (!dlink) {
      throw new Error('Could not download from Baidu Netdisk')
    }
    return baiduDownloadUrl(dlink, accessToken)
  }

  const temporaryLink = async (fsId: string) =>
    withAccessToken((accessToken) => fetchBaiduDlink(fsId, accessToken))

  const md5OfBlob = async (blob: Blob) => {
    const hashed = await deps.worker.computeMd5(blob)
    return hashed || computeMd5(blob)
  }

  const materializeFile = async (file: BaiduPickedFile): Promise<BaiduMaterial> => {
    const extension = getExtension(file.name, true) || ''
    const handle = baiduShelfHandle(file.id)
    const provisional = provisionalRemoteMaterial('baidu', file.id, file.size)
    if (provisional) {
      return {
        simpleId: provisional.simpleId,
        handle,
        fileName: file.name,
        extension,
        size: provisional.size,
        customFileId: provisional.customFileId,
      }
    }
    const sampled = await withAccessToken(async (accessToken) => {
      const link = await fetchBaiduDlink(file.id, accessToken)
      const source = await openHttpByteSource(deps.httpClient, link, {
        ...nativeBaiduDownloadOptions(deps.device),
        ...(file.size > 0 ? { fileSize: file.size } : {}),
      })
      try {
        if (source.size > 0 && source.size <= 4096) {
          const failed = baiduRangeError(await source.read(0, source.size))
          if (failed) {
            throw failed
          }
        }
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

  const list = async (input: NetdiskListInput): Promise<NetdiskPage> => {
    const keyword = input.keyword?.trim() ?? ''
    if (keyword) {
      const page = Number(input.cursor || '1')
      const result = await search(keyword, Number.isFinite(page) && page > 0 ? page : 1, input.signal)
      return {
        entries: result.entries.map(toEntry),
        nextCursor: result.nextStart != null ? String(result.nextStart) : undefined,
      }
    }
    const dir = input.folderId?.trim() || '/'
    const start = Number(input.cursor || '0')
    const result = await listDirectory(dir, Number.isFinite(start) && start > 0 ? start : 0, input.signal)
    return {
      entries: result.entries.map(toEntry),
      nextCursor: result.nextStart != null ? String(result.nextStart) : undefined,
    }
  }

  return {
    id: 'baidu',
    connect,
    list,
    resolveDownload: async (entry) => {
      const fsId = entry.fsId?.trim() || entry.id
      const url = await temporaryLink(fsId)
      return { url, fileName: entry.name, size: entry.size }
    },
    materialize: (entry) =>
      materializeFile({
        id: entry.fsId?.trim() || entry.id,
        name: entry.name,
        size: entry.size,
      }),
  }
}
