import { openHttpByteSource } from '@foxycape/core/kernal/io/HttpByteSource'
import { OauthAuthorizeParameters } from '@/account/IPassport'
import { computeMd5 } from '@/crypto/MD5'
import { getHostContext, hasHostContext } from '@/hostContext'
import { simpleIdFromByteSource } from '@/mediaTypes/simpleIdSample'
import { provisionalRemoteMaterial } from '../provisionalSimpleId'
import { resourceExtensions } from '../bookExtensions'
import { getBookExtension } from '../chooseBookFiles'
import { abortControllerFrom, isNativeHost } from '../import/nativeNetdisk'
import { oneDriveAccount, type OneDriveAccountKind } from './catalog'
import {
  mapOneDriveDirectory,
  matchesOneDriveSearchQuery,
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

export type OneDriveConnectResult = 'ready' | 'need-login' | 'auth-failed' | 'not-supported'

export type OneDriveDirectoryPage = {
  entries: OneDriveDirectoryEntry[]
  nextLink?: string
}

export const oneDriveContentUrl = (fileId: string) =>
  `https://graph.microsoft.com/v1.0/me/drive/items/${encodeURIComponent(fileId)}/content`

export const isSupportedOneDriveName = (fileName: string, extensions = resourceExtensions()) => {
  const extension = getBookExtension(fileName).toLowerCase()
  if (!extension) {
    return false
  }
  return extensions.some((item) => item.toLowerCase() === extension)
}

const authorizeOneDrive = async (kind: OneDriveAccountKind) => {
  const account = oneDriveAccount(kind)
  if (!account.supported || !hasHostContext()) {
    return false
  }
  const { passport } = getHostContext()
  return new Promise<boolean>((resolve) => {
    void passport
      .login(new OauthAuthorizeParameters(account.oauthName, true), {
        success: async () => resolve(true),
        failed: async () => resolve(false),
      })
      .catch(() => resolve(false))
  })
}

export const connectOneDrive = async (kind: OneDriveAccountKind): Promise<OneDriveConnectResult> => {
  const account = oneDriveAccount(kind)
  if (!account.supported) {
    return 'not-supported'
  }
  const existing = await oneDriveAccessToken(kind)
  if (existing) {
    return 'ready'
  }
  const authorized = await authorizeOneDrive(kind)
  if (!authorized) {
    return 'auth-failed'
  }
  const accessToken = await oneDriveAccessToken(kind, true)
  return accessToken ? 'ready' : 'auth-failed'
}

const readNextLink = (body: unknown) => {
  if (!body || typeof body !== 'object' || !('@odata.nextLink' in body)) {
    return undefined
  }
  const link = (body as { '@odata.nextLink'?: unknown })['@odata.nextLink']
  return typeof link === 'string' && link ? link : undefined
}

const readOneDrivePayload = async (url: string, accessToken: string, signal?: AbortSignal) => {
  if (isNativeHost()) {
    return (await getHostContext().httpClient.get(url, {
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
  extensions: string[],
  searchQuery?: string,
): Promise<OneDriveDirectoryPage> => {
  const body = await readOneDrivePayload(url, accessToken, signal)
  const value = body && typeof body === 'object' && 'value' in body ? body.value : []
  const isSearch = searchQuery != null
  const mapped = mapOneDriveDirectory(
    value,
    (name) => isSupportedOneDriveName(name, extensions),
    isSearch,
  )
  return {
    entries: isSearch ? mapped.filter((entry) => matchesOneDriveSearchQuery(entry, searchQuery)) : mapped,
    nextLink: readNextLink(body),
  }
}

const withAccessToken = async <T>(kind: OneDriveAccountKind, run: (accessToken: string) => Promise<T>) => {
  const accessToken = await oneDriveAccessToken(kind)
  if (!accessToken) {
    throw new OneDriveAuthError()
  }
  try {
    return await run(accessToken)
  } catch (error) {
    if (!isOneDriveUnauthorized(error)) {
      throw error
    }
    const refreshed = await oneDriveAccessToken(kind, true)
    if (!refreshed) {
      throw new OneDriveAuthError()
    }
    return run(refreshed)
  }
}

export const listOneDriveDirectory = async (
  kind: OneDriveAccountKind,
  url: string,
  signal?: AbortSignal,
  extensions = resourceExtensions(),
): Promise<OneDriveDirectoryPage> =>
  withAccessToken(kind, (accessToken) => fetchDirectory(url, accessToken, signal, extensions))

/** `nextLink` loads a following page. The first page searches the whole drive. */
export const searchOneDrive = async (
  kind: OneDriveAccountKind,
  query: string,
  nextLink?: string,
  signal?: AbortSignal,
  extensions = resourceExtensions(),
): Promise<OneDriveDirectoryPage> =>
  withAccessToken(kind, (accessToken) =>
    fetchDirectory(nextLink || oneDriveSearchUrl(query), accessToken, signal, extensions, query),
  )

const md5OfBlob = async (blob: Blob) => {
  const worker = hasHostContext() ? getHostContext().globalWorker : undefined
  if (worker) {
    return worker.computeMd5(blob)
  }
  return computeMd5(blob)
}

export const materializeOneDriveFile = async (
  kind: OneDriveAccountKind,
  file: OneDrivePickedFile,
): Promise<OneDriveMaterial> => {
  const account = oneDriveAccount(kind)
  if (!account.supported) {
    throw new Error('Could not download from OneDrive')
  }
  const extension = getBookExtension(file.name)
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
  if (!account.supported || !hasHostContext()) {
    throw new Error('Could not download from OneDrive')
  }
  const sampled = await withAccessToken(kind, async (accessToken) => {
    const source = await openHttpByteSource(
      getHostContext().httpClient,
      handle,
      oneDriveRequestOptions(file.size > 0 ? { fileSize: file.size } : undefined, accessToken),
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
