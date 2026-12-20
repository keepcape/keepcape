import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import { isNativeHost, type NativeHostDevice } from '../import/nativeNetdisk'
import { lookupBookshelfResource, type BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'

export class GoogleDriveAuthError extends Error {
  constructor() {
    super('Could not authorize Google Drive')
    this.name = 'GoogleDriveAuthError'
  }
}

export const isGoogleDriveUnauthorized = (error: unknown) => {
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

/** Access token stored on this device. The refresh token stays on the server. */
export const googleDriveAccessToken = async (credentials: INetdiskCredentials, forceRefresh = false) =>
  credentials.readAccessToken('google', forceRefresh)

export const googleDriveRequestOptions = (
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

/** Attach a bearer token only when the shelf row came from Google Drive. */
export const prepareGoogleDriveDownload = async (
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
  if (resource?.from !== 'googledrive') {
    return options
  }
  const accessToken = await googleDriveAccessToken(credentials, forceRefresh)
  if (!accessToken) {
    throw new GoogleDriveAuthError()
  }
  return googleDriveRequestOptions(options, accessToken, device)
}

export const isGoogleDriveShelfFile = async (
  options: FileUrlParserOptions | undefined,
  lookup: BookshelfResourceLookup,
) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return false
  }
  const resource = await lookupBookshelfResource({ simpleId }, lookup)
  return resource?.from === 'googledrive'
}
