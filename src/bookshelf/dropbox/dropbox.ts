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

export type DropboxNetdiskDeps = {
  credentials: INetdiskCredentials
  authorize: INetdiskAuthorize
  httpClient: IHttpClient
  device: IDevice
  worker: Pick<IGlobalWorker, 'computeMd5'>
}

export const dropboxShelfHandle = (fileId: string) => {
  const path = dropboxApiPath(fileId)
  return `https://api.dropboxapi.com/2/files/get_temporary_link#${encodeURIComponent(path)}`
}

export const isSupportedDropboxName = (fileName: string, extensions = formatCatalogExtensions()) => {
  const extension = getExtension(fileName, true) || ''
  if (!extension) {
    return false
  }
  return extensions.some((item) => item.toLowerCase() === extension)
}

const toEntry = (entry: DropboxDirectoryEntry): NetdiskEntry => ({
  id: entry.id,
  name: entry.name,
  isFolder: entry.isFolder,
  size: entry.size,
  modifiedAt: entry.modifiedAt,
  location: entry.location,
})

export const createDropboxNetdisk = (deps: DropboxNetdiskDeps): INetdisk => {
  const authorizeDropbox = async () =>
    new Promise<boolean>((resolve) => {
      void deps.authorize
        .authorize('Dropbox', {
          success: async () => resolve(true),
          failed: async () => resolve(false),
        })
        .catch(() => resolve(false))
    })

  const connect = async (force = false) => {
    if (!force) {
      const existing = await dropboxAccessToken(deps.credentials)
      if (existing) {
        return 'ready' as const
      }
    }
    const authorized = await authorizeDropbox()
    if (!authorized) {
      return 'auth-failed' as const
    }
    const accessToken = await dropboxAccessToken(deps.credentials, true)
    return accessToken ? ('ready' as const) : ('auth-failed' as const)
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
    if (!isNativeHost(deps.device)) {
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
      return await deps.httpClient.post(url, body, {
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

  const withAccessToken = async <T>(run: (accessToken: string) => Promise<T>) => {
    const accessToken = await dropboxAccessToken(deps.credentials)
    if (!accessToken) {
      throw new DropboxAuthError()
    }
    try {
      return await run(accessToken)
    } catch (error) {
      if (error instanceof DropboxScopeError || !isDropboxUnauthorized(error)) {
        throw error
      }
      const refreshed = await dropboxAccessToken(deps.credentials, true)
      if (!refreshed) {
        throw new DropboxAuthError()
      }
      return run(refreshed)
    }
  }

  const fetchDirectory = async (
    folderId: string,
    cursor: string | undefined,
    accessToken: string,
    signal: AbortSignal | undefined,
  ): Promise<DropboxDirectoryPage> => {
    const body = await postDropbox(
      cursor ? DROPBOX_LIST_FOLDER_CONTINUE_URL : DROPBOX_LIST_FOLDER_URL,
      cursor ? { cursor } : dropboxListFolderBody(folderId),
      accessToken,
      signal,
    )
    return readDropboxListPage(body, (name) => isSupportedDropboxName(name))
  }

  const fetchSearch = async (
    query: string,
    cursor: string | undefined,
    accessToken: string,
    signal: AbortSignal | undefined,
  ): Promise<DropboxDirectoryPage> => {
    const body = await postDropbox(
      cursor ? DROPBOX_SEARCH_CONTINUE_URL : DROPBOX_SEARCH_URL,
      cursor ? { cursor } : dropboxSearchBody(query),
      accessToken,
      signal,
    )
    return readDropboxSearchPage(body, (name) => isSupportedDropboxName(name))
  }

  const fetchTemporaryLink = async (fileId: string, accessToken: string) => {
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

  const temporaryLink = async (fileId: string) =>
    withAccessToken((accessToken) => fetchTemporaryLink(fileId, accessToken))

  const md5OfBlob = async (blob: Blob) => {
    const hashed = await deps.worker.computeMd5(blob)
    return hashed || computeMd5(blob)
  }

  const materializeFile = async (file: DropboxPickedFile): Promise<DropboxMaterial> => {
    const extension = getExtension(file.name, true) || ''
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
    const sampled = await withAccessToken(async (accessToken) => {
      const link = await fetchTemporaryLink(file.id, accessToken)
      const source = await openHttpByteSource(deps.httpClient, link, {
        ...nativeNetdiskOptions(deps.device),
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

  const list = async (input: NetdiskListInput): Promise<NetdiskPage> => {
    const keyword = input.keyword?.trim() ?? ''
    const page = keyword
      ? await withAccessToken((accessToken) => fetchSearch(keyword, input.cursor, accessToken, input.signal))
      : await withAccessToken((accessToken) =>
          fetchDirectory(input.folderId ?? '', input.cursor, accessToken, input.signal),
        )
    return {
      entries: page.entries.map(toEntry),
      nextCursor: page.cursor,
    }
  }

  return {
    id: 'dropbox',
    connect,
    list,
    resolveDownload: async (entry) => {
      const url = await temporaryLink(entry.id)
      return { url, fileName: entry.name, size: entry.size }
    },
    materialize: (entry) => materializeFile({ id: entry.id, name: entry.name, size: entry.size }),
  }
}
