import { openHttpByteSource } from '@foxycape/core/kernal/io/HttpByteSource'
import { OauthAuthorizeParameters } from '@/account/IPassport'
import { computeMd5 } from '@/crypto/MD5'
import { getHostContext, hasHostContext } from '@/hostContext'
import { simpleIdFromByteSource } from '@/mediaTypes/simpleIdSample'
import { provisionalRemoteMaterial } from '../provisionalSimpleId'
import { resourceExtensions } from '../bookExtensions'
import { getBookExtension } from '../chooseBookFiles'
import {
  DROPBOX_LIST_FOLDER_CONTINUE_URL,
  DROPBOX_LIST_FOLDER_URL,
  DROPBOX_SEARCH_CONTINUE_URL,
  DROPBOX_SEARCH_URL,
  dropboxApiPath,
  dropboxListFolderBody,
  dropboxSearchBody,
  readDropboxListPage,
  readDropboxSearchPage,
  type DropboxDirectoryEntry,
} from './dropboxBrowse'
import { abortControllerFrom, isNativeHost, nativeNetdiskOptions } from '../import/nativeNetdisk'
import {
  DropboxAuthError,
  DropboxScopeError,
  dropboxAccessToken,
  isDropboxInsufficientScope,
  isDropboxUnauthorized,
} from './dropboxAuth'

export { dropboxApiPath }

const TEMPORARY_LINK_URL = 'https://api.dropboxapi.com/2/files/get_temporary_link'

export type DropboxPickedFile = {
  id: string
  name: string
  size: number
}

export type DropboxConnectResult = 'ready' | 'need-login' | 'auth-failed'

export type DropboxDirectoryPage = {
  entries: DropboxDirectoryEntry[]
  cursor?: string
}

export type DropboxMaterial = {
  simpleId: string
  handle: string
  fileName: string
  extension: string
  size: number
  customFileId: string
}

export const dropboxShelfHandle = (fileId: string) => {
  const path = dropboxApiPath(fileId)
  return `https://api.dropboxapi.com/2/files/get_temporary_link#${encodeURIComponent(path)}`
}

export const isSupportedDropboxName = (fileName: string, extensions = resourceExtensions()) => {
  const extension = getBookExtension(fileName).toLowerCase()
  if (!extension) {
    return false
  }
  return extensions.some((item) => item.toLowerCase() === extension)
}

const authorizeDropbox = async () => {
  if (!hasHostContext()) {
    return false
  }
  const { passport } = getHostContext()
  return new Promise<boolean>((resolve) => {
    void passport
      .login(new OauthAuthorizeParameters('Dropbox', true), {
        success: async () => resolve(true),
        failed: async () => resolve(false),
      })
      .catch(() => resolve(false))
  })
}

/** `force` starts a new Dropbox consent, including when the current token cannot list files. */
export const connectDropbox = async (force = false): Promise<DropboxConnectResult> => {
  if (!force) {
    const existing = await dropboxAccessToken()
    if (existing) {
      return 'ready'
    }
  }
  const authorized = await authorizeDropbox()
  if (!authorized) {
    return 'auth-failed'
  }
  const accessToken = await dropboxAccessToken(true)
  return accessToken ? 'ready' : 'auth-failed'
}

const readTemporaryLink = (body: unknown) => {
  if (!body || typeof body !== 'object' || !('link' in body)) {
    return ''
  }
  const link = body.link
  return typeof link === 'string' ? link.trim() : ''
}

const throwIfDropboxFailed = async (response: Response) => {
  if (response.ok) {
    return
  }
  let body: unknown
  try {
    body = await response.json()
  } catch {
    body = undefined
  }
  if (isDropboxInsufficientScope(body)) {
    throw new DropboxScopeError()
  }
  if (response.status === 401) {
    throw new Error('Unauthorized! status: 401')
  }
  throw new Error(`HTTP error! status: ${response.status}`)
}

const scopeBodyFromError = (error: unknown) => {
  if (!error || typeof error !== 'object' || !('message' in error)) {
    return undefined
  }
  const message = String(error.message)
  const start = message.indexOf('{')
  if (start < 0) {
    return undefined
  }
  try {
    return JSON.parse(message.slice(start)) as unknown
  } catch {
    return undefined
  }
}

const postDropbox = async (
  url: string,
  body: unknown,
  accessToken: string,
  signal: AbortSignal | undefined,
) => {
  if (!isNativeHost()) {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
      signal,
    })
    await throwIfDropboxFailed(response)
    return response.json() as Promise<unknown>
  }
  try {
    return await getHostContext().httpClient.post(url, body, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      requestBodyType: 'raw',
      responseType: 'json',
      abortController: abortControllerFrom(signal),
      requireCORSProxy: true,
    })
  } catch (error) {
    if (isDropboxInsufficientScope(scopeBodyFromError(error))) {
      throw new DropboxScopeError()
    }
    throw error
  }
}

const fetchDirectory = async (
  folderId: string,
  cursor: string | undefined,
  accessToken: string,
  signal: AbortSignal | undefined,
  extensions: string[],
): Promise<DropboxDirectoryPage> => {
  const body = await postDropbox(
    cursor ? DROPBOX_LIST_FOLDER_CONTINUE_URL : DROPBOX_LIST_FOLDER_URL,
    cursor ? { cursor } : dropboxListFolderBody(folderId),
    accessToken,
    signal,
  )
  return readDropboxListPage(body, (name) => isSupportedDropboxName(name, extensions))
}

const withAccessToken = async <T>(run: (accessToken: string) => Promise<T>) => {
  const accessToken = await dropboxAccessToken()
  if (!accessToken) {
    throw new DropboxAuthError()
  }
  try {
    return await run(accessToken)
  } catch (error) {
    if (error instanceof DropboxScopeError || !isDropboxUnauthorized(error)) {
      throw error
    }
    const refreshed = await dropboxAccessToken(true)
    if (!refreshed) {
      throw new DropboxAuthError()
    }
    return run(refreshed)
  }
}

const fetchSearch = async (
  query: string,
  cursor: string | undefined,
  accessToken: string,
  signal: AbortSignal | undefined,
  extensions: string[],
): Promise<DropboxDirectoryPage> => {
  const body = await postDropbox(
    cursor ? DROPBOX_SEARCH_CONTINUE_URL : DROPBOX_SEARCH_URL,
    cursor ? { cursor } : dropboxSearchBody(query),
    accessToken,
    signal,
  )
  return readDropboxSearchPage(body, (name) => isSupportedDropboxName(name, extensions))
}

/** `cursor` loads a following page. The first page searches the whole Dropbox. */
export const searchDropbox = async (
  query: string,
  cursor?: string,
  signal?: AbortSignal,
  extensions = resourceExtensions(),
): Promise<DropboxDirectoryPage> =>
  withAccessToken((accessToken) => fetchSearch(query, cursor, accessToken, signal, extensions))

export const listDropboxDirectory = async (
  folderId: string,
  cursor?: string,
  signal?: AbortSignal,
  extensions = resourceExtensions(),
): Promise<DropboxDirectoryPage> =>
  withAccessToken((accessToken) => fetchDirectory(folderId, cursor, accessToken, signal, extensions))

export const fetchDropboxTemporaryLink = async (fileId: string, accessToken: string) => {
  const path = dropboxApiPath(fileId)
  if (!path) {
    throw new Error('Could not download from Dropbox')
  }
  const link = readTemporaryLink(await postDropbox(TEMPORARY_LINK_URL, { path }, accessToken, undefined))
  if (!link) {
    throw new Error('Could not download from Dropbox')
  }
  return link
}

export const dropboxTemporaryLink = async (fileId: string) =>
  withAccessToken((accessToken) => fetchDropboxTemporaryLink(fileId, accessToken))

const md5OfBlob = async (blob: Blob) => {
  const worker = hasHostContext() ? getHostContext().globalWorker : undefined
  if (worker) {
    return worker.computeMd5(blob)
  }
  return computeMd5(blob)
}

export const materializeDropboxFile = async (file: DropboxPickedFile): Promise<DropboxMaterial> => {
  const extension = getBookExtension(file.name)
  const handle = dropboxShelfHandle(file.id)
  const provisional = provisionalRemoteMaterial('dropbox', file.id, file.size)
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
  if (!hasHostContext()) {
    throw new Error('Could not download from Dropbox')
  }
  const sampled = await withAccessToken(async (accessToken) => {
    const link = await fetchDropboxTemporaryLink(file.id, accessToken)
    const source = await openHttpByteSource(getHostContext().httpClient, link, {
      ...nativeNetdiskOptions(),
      ...(file.size > 0 ? { fileSize: file.size } : {}),
    })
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
