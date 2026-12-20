import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import { isNativeHost, type NativeHostDevice } from '../import/nativeNetdisk'
import { lookupBookshelfResource, type BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'
import { oneDriveAccount, oneDriveKindForSource, type OneDriveAccountKind } from './catalog'

export class OneDriveAuthError extends Error {
  constructor() {
    super('Could not authorize OneDrive')
    this.name = 'OneDriveAuthError'
  }
}

export const isOneDriveUnauthorized = (error: unknown) => {
  if (!error || typeof error !== 'object') {
    return false
  }
  const status = 'status' in error ? Number(error.status) : Number.NaN
  if (status === 401) {
    return true
  }
  const message = 'message' in error ? String(error.message) : ''
  return /status:\s*401\b/.test(message)
}

/** Access token for one OneDrive account kind. The refresh token stays on the server. */
export const oneDriveAccessToken = async (
  credentials: INetdiskCredentials,
  kind: OneDriveAccountKind,
  forceRefresh = false,
) => {
  const account = oneDriveAccount(kind)
  if (!account.supported) {
    return ''
  }
  return credentials.readAccessToken(account.platform, forceRefresh)
}

export const oneDriveRequestOptions = (
  options: FileUrlParserOptions | undefined,
  accessToken: string,
  device?: NativeHostDevice,
) => {
  const next = Object.assign(new FileUrlParserOptions(), options)
  next.authorizationKey = 'Authorization'
  next.authorizationValue = `Bearer ${accessToken}`
  if (isNativeHost(device)) {
    next.requireCORSProxy = true
  }
  return next
}

/** Attach a bearer token only when the shelf row came from a supported OneDrive account. */
export const prepareOneDriveDownload = async (
  credentials: INetdiskCredentials,
  lookup: BookshelfResourceLookup,
  options?: FileUrlParserOptions,
  forceRefresh = false,
  device?: NativeHostDevice,
) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return options
  }
  const resource = await lookupBookshelfResource({ simpleId }, lookup)
  const kind = oneDriveKindForSource(resource?.from)
  if (!kind) {
    return options
  }
  const accessToken = await oneDriveAccessToken(credentials, kind, forceRefresh)
  if (!accessToken) {
    throw new OneDriveAuthError()
  }
  return oneDriveRequestOptions(options, accessToken, device)
}

export const isOneDriveShelfFile = async (
  options: FileUrlParserOptions | undefined,
  lookup: BookshelfResourceLookup,
) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return false
  }
  const resource = await lookupBookshelfResource({ simpleId }, lookup)
  return oneDriveKindForSource(resource?.from) != null
}
