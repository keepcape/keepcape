import { getExtension } from '@foxycape/core/kernal/common/path'
import { openHttpByteSource } from '@foxycape/core/kernal/io/HttpByteSource'
import type { IDevice, ILocale } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { computeMd5 } from '@/crypto/MD5'
import { releaseUnusedOauthPopup } from '@/netdisk/oauthPopup'
import { simpleIdFromByteSource } from '@/fileVisitor/simpleIdSample'
import type { IFileVisitor } from '@/fileVisitor'
import { provisionalRemoteMaterial } from '@/resource'
import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'
import type { AppConfigFile } from '@/config/appConfig'
import type { INetdiskAuthorize } from '@/netdisk/INetdiskAuthorize'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import type { BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'
import { nativeNetdiskOptions } from '../import/nativeNetdisk'
import type { GoogleDriveCallbackFile } from './googleDriveCallback'
import {
  GoogleDriveAuthError,
  googleDriveAccessToken,
  googleDriveRequestOptions,
  isGoogleDriveShelfFile,
  isGoogleDriveUnauthorized,
  prepareGoogleDriveDownload,
} from './googleDriveAuth'
import type {
  GoogleDriveMaterial,
  GoogleDrivePickedFile,
  GoogleDrivePickResult,
  IGoogleDrive,
} from './IGoogleDrive'

export type { GoogleDriveMaterial, GoogleDrivePickedFile, GoogleDrivePickResult, IGoogleDrive }

const PICKER_SCRIPT = 'https://apis.google.com/js/api.js'

const MIME_BY_EXTENSION: Record<string, string> = {
  '.epub': 'application/epub+zip',
  '.pdf': 'application/pdf',
  '.mobi': 'application/x-mobipocket-ebook',
  '.azw3': 'application/vnd.amazon.ebook',
  '.fb2': 'application/x-fictionbook+xml',
  '.txt': 'text/plain',
  '.html': 'text/html',
  '.htm': 'text/html',
  '.xhtml': 'application/xhtml+xml',
  '.xml': 'application/xml',
}

type PickerDoc = {
  id?: string
  name?: string
  sizeBytes?: number | string
}

type PickerData = {
  action?: string
  docs?: PickerDoc[]
  [key: string]: unknown
}

type PickerBuilder = {
  addView: (view: unknown) => PickerBuilder
  setOAuthToken: (token: string) => PickerBuilder
  setDeveloperKey: (key: string) => PickerBuilder
  setAppId: (appId: string) => PickerBuilder
  setCallback: (callback: (data: PickerData) => void) => PickerBuilder
  setOrigin: (origin: string) => PickerBuilder
  setSelectableMimeTypes: (mimeTypes: string) => PickerBuilder
  enableFeature: (feature: string) => PickerBuilder
  build: () => { setVisible: (visible: boolean) => void }
}

type PickerApi = {
  DocsView: new (viewId: string) => {
    setMimeTypes: (mimeTypes: string) => unknown
    setIncludeFolders: (include: boolean) => unknown
    setSelectFolderEnabled: (enabled: boolean) => unknown
  }
  ViewId: { DOCS: string }
  Action: { PICKED: string; CANCEL: string }
  Response: { ACTION: string; DOCUMENTS: string }
  Feature: { MULTISELECT_ENABLED: string }
  PickerBuilder: new () => PickerBuilder
}

type PickerHost = typeof globalThis & {
  gapi?: { load: (api: string, callback: () => void) => void }
  google?: { picker?: PickerApi }
}

const pickerHost = () => globalThis as PickerHost

let pickerLoader: Promise<PickerApi> | undefined

export type GoogleDriveDeps = {
  credentials: INetdiskCredentials
  authorize: INetdiskAuthorize
  httpClient: IHttpClient
  device: IDevice
  locale: ILocale
  worker: Pick<IGlobalWorker, 'computeMd5'>
  fileVisitor: Pick<IFileVisitor, 'downloadFile'>
  appConfig: AppConfigFile
  pickGoogleDriveFiles?: (
    accessToken: string,
  ) => Promise<{ id?: string; name?: string; sizeBytes?: number | string }[] | null>
}

export const googleDriveMediaUrl = (fileId: string) =>
  `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media`

export const supportedGoogleDriveMimeTypes = (extensions = formatCatalogExtensions()) => {
  const mimeTypes = extensions
    .map((extension) => MIME_BY_EXTENSION[extension.toLowerCase()])
    .filter((mimeType): mimeType is string => Boolean(mimeType))
  mimeTypes.push('application/octet-stream')
  return [...new Set(mimeTypes)].join(',')
}

export const isSupportedGoogleDriveName = (fileName: string, extensions = formatCatalogExtensions()) => {
  const extension = getExtension(fileName, true) || ''
  if (!extension) {
    return false
  }
  return extensions.some((item) => item.toLowerCase() === extension)
}

const loadPickerApi = () => {
  if (!pickerLoader) {
    pickerLoader = new Promise((resolve, reject) => {
      const finish = () => {
        const gapi = pickerHost().gapi
        if (!gapi) {
          reject(new Error('Could not open Google Drive'))
          return
        }
        gapi.load('picker', () => {
          const picker = pickerHost().google?.picker
          if (!picker) {
            reject(new Error('Could not open Google Drive'))
            return
          }
          resolve(picker)
        })
      }
      if (pickerHost().gapi) {
        finish()
        return
      }
      const script = document.createElement('script')
      script.src = PICKER_SCRIPT
      script.async = true
      script.onload = () => finish()
      script.onerror = () => reject(new Error('Could not open Google Drive'))
      document.head.appendChild(script)
    })
    pickerLoader.catch(() => {
      pickerLoader = undefined
    })
  }
  return pickerLoader
}

const readPickedDocs = (picker: PickerApi, data: PickerData) => {
  const actionKey = picker.Response?.ACTION ?? 'action'
  const docsKey = picker.Response?.DOCUMENTS ?? 'docs'
  const action = String(data.action ?? data[actionKey] ?? '')
  const cancelAction = picker.Action?.CANCEL ?? 'cancel'
  const pickedAction = picker.Action?.PICKED ?? 'picked'
  if (action === cancelAction || action === 'cancel') {
    return []
  }
  if (action !== pickedAction && action !== 'picked') {
    return undefined
  }
  const docs = data.docs ?? (data[docsKey] as PickerDoc[] | undefined) ?? []
  return docs
}

const openPicker = async (picker: PickerApi, accessToken: string, apiKey: string, appId: string) => {
  const mimeTypes = supportedGoogleDriveMimeTypes()
  const view = new picker.DocsView(picker.ViewId.DOCS)
  view.setMimeTypes(mimeTypes)
  view.setIncludeFolders(true)
  view.setSelectFolderEnabled(false)
  return new Promise<PickerDoc[] | undefined>((resolve) => {
    let settled = false
    const finish = (docs: PickerDoc[] | undefined) => {
      if (settled) {
        return
      }
      settled = true
      resolve(docs)
    }
    const builder = new picker.PickerBuilder()
      .addView(view)
      .setOAuthToken(accessToken)
      .setDeveloperKey(apiKey)
      .setAppId(appId)
      .setSelectableMimeTypes(mimeTypes)
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setCallback((data) => {
        const docs = readPickedDocs(picker, data)
        if (docs) {
          finish(docs)
        }
      })
    const origin = globalThis.location?.origin ?? ''
    if (origin.startsWith('http')) {
      builder.setOrigin(origin)
    }
    builder.build().setVisible(true)
  })
}

export const openGoogleDrivePicker = async (accessToken: string, apiKey: string, appId: string) => {
  const picker = await loadPickerApi()
  const docs = await openPicker(picker, accessToken, apiKey, appId)
  return docs ?? []
}

const filesFromDocs = (docs: PickerDoc[]): GoogleDrivePickResult => {
  const extensions = formatCatalogExtensions()
  const files: GoogleDrivePickedFile[] = []
  let unsupported = 0
  for (const doc of docs) {
    const id = doc.id?.trim() ?? ''
    const name = doc.name?.trim() ?? ''
    if (!id || !name) {
      unsupported += 1
      continue
    }
    if (!isSupportedGoogleDriveName(name, extensions)) {
      unsupported += 1
      continue
    }
    const size = Number(doc.sizeBytes)
    files.push({
      id,
      name,
      size: Number.isFinite(size) && size > 0 ? size : 0,
    })
  }
  return { ok: true, files, unsupported }
}

export const describeGoogleDriveFiles = async (
  deps: Pick<GoogleDriveDeps, 'credentials' | 'httpClient' | 'device'>,
  ids: string[],
): Promise<GoogleDriveCallbackFile[]> => {
  const files: GoogleDriveCallbackFile[] = []
  const withAccessToken = async <T>(run: (accessToken: string) => Promise<T>) => {
    const accessToken = await googleDriveAccessToken(deps.credentials)
    if (!accessToken) {
      throw new GoogleDriveAuthError()
    }
    try {
      return await run(accessToken)
    } catch (error) {
      if (!isGoogleDriveUnauthorized(error)) {
        throw error
      }
      const refreshed = await googleDriveAccessToken(deps.credentials, true)
      if (!refreshed) {
        throw new GoogleDriveAuthError()
      }
      return run(refreshed)
    }
  }
  for (const id of ids) {
    try {
      const info = await withAccessToken(async (accessToken) => {
        const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?fields=id,name,size`
        return (await deps.httpClient.get(url, {
          responseType: 'json',
          headers: { Authorization: `Bearer ${accessToken}` },
          ...nativeNetdiskOptions(deps.device),
        })) as { id?: string; name?: string; size?: string }
      })
      files.push({
        id: info?.id?.trim() || id,
        name: info?.name,
        sizeBytes: info?.size,
      })
    } catch (error) {
      if (error instanceof GoogleDriveAuthError || isGoogleDriveUnauthorized(error)) {
        throw error instanceof GoogleDriveAuthError ? error : new GoogleDriveAuthError()
      }
    }
  }
  return files
}

export const createGoogleDrive = (deps: GoogleDriveDeps): IGoogleDrive => {
  const googleDriveConfig = () => {
    const google = deps.appConfig.oauth?.google
    return {
      apiKey: google?.apiKey?.trim() ?? '',
      appId: google?.appId?.trim() ?? '',
    }
  }

  const authorizeGoogleDrive = async () =>
    new Promise<boolean>((resolve) => {
      void deps.authorize
        .authorize('Google', {
          success: async () => resolve(true),
          failed: async () => resolve(false),
        })
        .catch(() => resolve(false))
    })

  const ensureAccessToken = async (): Promise<GoogleDrivePickResult | string> => {
    const existing = await googleDriveAccessToken(deps.credentials)
    if (existing) {
      releaseUnusedOauthPopup()
      return existing
    }
    const justAuthorized = await authorizeGoogleDrive()
    if (!justAuthorized) {
      return { ok: false, reason: 'auth-failed' }
    }
    const authorizedToken = await googleDriveAccessToken(deps.credentials)
    if (authorizedToken) {
      releaseUnusedOauthPopup()
      return authorizedToken
    }
    return { ok: false, reason: 'auth-failed' }
  }

  const withAccessToken = async <T>(run: (accessToken: string) => Promise<T>) => {
    const accessToken = await googleDriveAccessToken(deps.credentials)
    if (!accessToken) {
      throw new GoogleDriveAuthError()
    }
    try {
      return await run(accessToken)
    } catch (error) {
      if (!isGoogleDriveUnauthorized(error)) {
        throw error
      }
      const refreshed = await googleDriveAccessToken(deps.credentials, true)
      if (!refreshed) {
        throw new GoogleDriveAuthError()
      }
      return run(refreshed)
    }
  }

  const md5OfBlob = async (blob: Blob) => {
    const hashed = await deps.worker.computeMd5(blob)
    return hashed || computeMd5(blob)
  }

  const pickBooks = async (): Promise<GoogleDrivePickResult> => {
    const hostedPicker = deps.pickGoogleDriveFiles
    if (hostedPicker) {
      try {
        const docs = await hostedPicker('')
        if (!docs) {
          return { ok: true, files: [], unsupported: 0 }
        }
        return filesFromDocs(docs)
      } catch (error) {
        if (error instanceof GoogleDriveAuthError) {
          return { ok: false, reason: 'auth-failed' }
        }
        return { ok: false, reason: 'picker-failed' }
      }
    }
    const access = await ensureAccessToken()
    if (typeof access !== 'string') {
      return access
    }
    const { apiKey, appId } = googleDriveConfig()
    if (!apiKey || !appId) {
      return { ok: false, reason: 'missing-config' }
    }
    try {
      const docs = await openGoogleDrivePicker(access, apiKey, appId)
      return filesFromDocs(docs)
    } catch {
      return { ok: false, reason: 'picker-failed' }
    }
  }

  const materialize = async (file: GoogleDrivePickedFile): Promise<GoogleDriveMaterial> => {
    const extension = getExtension(file.name, true) || ''
    const handle = googleDriveMediaUrl(file.id)
    const provisional = provisionalRemoteMaterial('googledrive', file.id, file.size)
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
        googleDriveRequestOptions(file.size > 0 ? { fileSize: file.size } : undefined, accessToken, deps.device),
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

  const authMessage = () =>
    deps.locale.getText('bookshelf.importGoogleAuthFailed', 'Could not authorize Google Drive. Try again.')

  const download = async (
    downloadUrl: string,
    cachePath: string,
    options: FileUrlParserOptions | undefined,
    progress: FileUrlParserOptions['fileDownloadingCallback'],
    expectedSize: number,
    lookup: BookshelfResourceLookup,
  ) => {
    const run = async (forceRefresh: boolean) => {
      const prepared = await prepareGoogleDriveDownload(
        deps.credentials,
        lookup,
        options,
        forceRefresh,
        deps.device,
      )
      return deps.fileVisitor.downloadFile(downloadUrl, cachePath, {
        ...prepared,
        ...(expectedSize > 0 ? { fileSize: expectedSize } : {}),
        fileDownloadingCallback: progress,
      })
    }
    try {
      return await run(false)
    } catch (error) {
      if (error instanceof GoogleDriveAuthError) {
        throw new Error(authMessage())
      }
      if (!isGoogleDriveUnauthorized(error) || !(await isGoogleDriveShelfFile(options, lookup))) {
        throw error
      }
      try {
        return await run(true)
      } catch (retryError) {
        if (retryError instanceof GoogleDriveAuthError) {
          throw new Error(authMessage())
        }
        throw retryError
      }
    }
  }

  return {
    ensureAccessToken,
    pickBooks,
    describeFiles: (ids) => describeGoogleDriveFiles(deps, ids),
    materialize,
    download,
  }
}
