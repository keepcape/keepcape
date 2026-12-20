import { getExtension } from '@foxycape/core/kernal/common/path'
import { openHttpByteSource } from '@foxycape/core/kernal/io/HttpByteSource'
import type { IDevice } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { computeMd5 } from '@/crypto/MD5'
import { simpleIdFromByteSource } from '@/fileVisitor/simpleIdSample'
import { provisionalRemoteMaterial } from '@/resource'
import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'
import type { INetdisk, NetdiskEntry, NetdiskListInput, NetdiskPage } from '@/netdisk/INetdisk'
import type { INetdiskAuthorize } from '@/netdisk/INetdiskAuthorize'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import { abortControllerFrom, isNativeHost } from '../import/nativeNetdisk'
import { oneDriveAccount, type OneDriveAccountKind } from './catalog'
import {
  mapOneDriveDirectory,
  matchesOneDriveSearchQuery,
  oneDriveChildrenUrl,
  oneDriveSearchUrl,
  type OneDriveDirectoryEntry,
} from './oneDriveBrowse'
import {
  isOneDriveUnauthorized,
  oneDriveAccessToken,
  oneDriveRequestOptions,
  OneDriveAuthError,
} from './oneDriveAuth'

export type OneDrivePickedFile = {
  id: string
  name: string
  size: number
}

export type OneDriveMaterial = {
  simpleId: string
  handle: string
  fileName: string
  extension: string
  size: number
  customFileId: string
}

export type OneDriveDirectoryPage = {
  entries: OneDriveDirectoryEntry[]
  nextLink?: string
}

export type OneDriveNetdiskDeps = {
  credentials: INetdiskCredentials
  authorize: INetdiskAuthorize
  httpClient: IHttpClient
  device: IDevice
  worker: Pick<IGlobalWorker, 'computeMd5'>
  kind?: OneDriveAccountKind
}

export const oneDriveContentUrl = (fileId: string) =>
  `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(fileId)}/content`

export const isSupportedOneDriveName = (fileName: string, extensions = formatCatalogExtensions()) => {
  const extension = getExtension(fileName, true) || ''
  if (!extension) {
    return false
  }
  return extensions.some((item) => item.toLowerCase() === extension)
}

const toEntry = (entry: OneDriveDirectoryEntry): NetdiskEntry => ({
  id: entry.id,
  name: entry.name,
  isFolder: entry.isFolder,
  size: entry.size,
  modifiedAt: entry.modifiedAt,
  location: entry.location,
})

export const createOneDriveNetdisk = (deps: OneDriveNetdiskDeps): INetdisk => {
  const kind = deps.kind ?? 'personal'

  const authorizeOneDrive = async () => {
    const account = oneDriveAccount(kind)
    if (!account.supported) {
      return false
    }
    return new Promise<boolean>((resolve) => {
      void deps.authorize
        .authorize(account.oauthName, {
          success: async () => resolve(true),
          failed: async () => resolve(false),
        })
        .catch(() => resolve(false))
    })
  }

  const connect = async () => {
    const account = oneDriveAccount(kind)
    if (!account.supported) {
      return 'not-supported' as const
    }
    const existing = await oneDriveAccessToken(deps.credentials, kind)
    if (existing) {
      return 'ready' as const
    }
    const authorized = await authorizeOneDrive()
    if (!authorized) {
      return 'auth-failed' as const
    }
    const accessToken = await oneDriveAccessToken(deps.credentials, kind, true)
    return accessToken ? ('ready' as const) : ('auth-failed' as const)
  }

  const readNextLink = (body: unknown) => {
    if (!body || typeof body !== 'object' || !('@odata.nextLink' in body)) {
      return undefined
    }
    const link = (body as { '@odata.nextLink'?: unknown })['@odata.nextLink']
    return typeof link === 'string' && link ? link : undefined
  }

  const readOneDrivePayload = async (url: string, accessToken: string, signal?: AbortSignal) => {
    if (isNativeHost(deps.device)) {
      return (await deps.httpClient.get(url, {
        headers: { Authorization: `Bearer ${accessToken}` },
        responseType: 'json',
        abortController: abortControllerFrom(signal),
        requireCORSProxy: true,
      })) as unknown
    }
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal,
    })
    if (response.status === 401) {
      throw new Error('Unauthorized! status: 401')
    }
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }
    return (await response.json()) as unknown
  }

  const fetchDirectory = async (
    url: string,
    accessToken: string,
    signal: AbortSignal | undefined,
    searchQuery?: string,
  ): Promise<OneDriveDirectoryPage> => {
    const body = await readOneDrivePayload(url, accessToken, signal)
    const value = body && typeof body === 'object' && 'value' in body ? body.value : []
    const isSearch = searchQuery != null
    const mapped = mapOneDriveDirectory(value, (name) => isSupportedOneDriveName(name), isSearch)
    return {
      entries: isSearch ? mapped.filter((entry) => matchesOneDriveSearchQuery(entry, searchQuery)) : mapped,
      nextLink: readNextLink(body),
    }
  }

  const withAccessToken = async <T>(run: (accessToken: string) => Promise<T>) => {
    const accessToken = await oneDriveAccessToken(deps.credentials, kind)
    if (!accessToken) {
      throw new OneDriveAuthError()
    }
    try {
      return await run(accessToken)
    } catch (error) {
      if (!isOneDriveUnauthorized(error)) {
        throw error
      }
      const refreshed = await oneDriveAccessToken(deps.credentials, kind, true)
      if (!refreshed) {
        throw new OneDriveAuthError()
      }
      return run(refreshed)
    }
  }

  const md5OfBlob = async (blob: Blob) => {
    const hashed = await deps.worker.computeMd5(blob)
    return hashed || computeMd5(blob)
  }

  const materializeFile = async (file: OneDrivePickedFile): Promise<OneDriveMaterial> => {
    const account = oneDriveAccount(kind)
    if (!account.supported) {
      throw new Error('Could not download from OneDrive')
    }
    const extension = getExtension(file.name, true) || ''
    const handle = oneDriveContentUrl(file.id)
    const provisional = provisionalRemoteMaterial('onedrive', file.id, file.size)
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
      const source = await openHttpByteSource(
        deps.httpClient,
        handle,
        oneDriveRequestOptions(file.size > 0 ? { fileSize: file.size } : undefined, accessToken, deps.device),
      )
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

  const list = async (input: NetdiskListInput): Promise<NetdiskPage> => {
    const keyword = input.keyword?.trim() ?? ''
    const page = await withAccessToken((accessToken) => {
      if (keyword) {
        return fetchDirectory(input.cursor || oneDriveSearchUrl(keyword), accessToken, input.signal, keyword)
      }
      return fetchDirectory(input.cursor || oneDriveChildrenUrl(input.folderId ?? ''), accessToken, input.signal)
    })
    return {
      entries: page.entries.map(toEntry),
      nextCursor: page.nextLink,
    }
  }

  return {
    id: 'onedrive',
    connect,
    list,
    resolveDownload: async (entry) => ({
      url: oneDriveContentUrl(entry.id),
      fileName: entry.name,
      size: entry.size,
    }),
    materialize: (entry) => materializeFile({ id: entry.id, name: entry.name, size: entry.size }),
  }
}
