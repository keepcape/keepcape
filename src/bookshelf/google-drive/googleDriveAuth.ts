import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { OauthBinding } from '@/account/OauthBinding'
import { getHostContext, hasHostContext } from '@/hostContext'
import { lookupBookshelfResource } from '@/reader/lookupBookshelfResource'
import { findOauth } from '@/user/userQueries'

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

/** Access token for the signed-in account. The refresh token stays on the server. */
export const googleDriveAccessToken = async (forceRefresh = false) => {
  if (!hasHostContext()) {
    return ''
  }
  const { apiClient, account } = getHostContext()
  const binding = new OauthBinding({ apiClient, account })
  const previous = findOauth('google', 'netdisk')?.accessToken ?? ''
  if (!previous) {
    await binding.loadNetdiskOauth('google')
    return findOauth('google', 'netdisk')?.accessToken ?? ''
  }
  await binding.checkNetdiskAuthorized('google', forceRefresh)
  return findOauth('google', 'netdisk')?.accessToken || previous
}

export const googleDriveRequestOptions = (
  options: FileUrlParserOptions | undefined,
  accessToken: string,
) => {
  const next = Object.assign(new FileUrlParserOptions(), options)
  next.authorizationKey = 'Authorization'
  next.authorizationValue = `Bearer ${accessToken}`
  return next
}

/** Attach a bearer token only when the shelf row came from Google Drive. */
export const prepareGoogleDriveDownload = async (
  options?: FileUrlParserOptions,
  forceRefresh = false,
) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return options
  }
  const resource = await lookupBookshelfResource({ simpleId })
  if (resource?.from !== 'googledrive') {
    return options
  }
  const accessToken = await googleDriveAccessToken(forceRefresh)
  if (!accessToken) {
    throw new GoogleDriveAuthError()
  }
  return googleDriveRequestOptions(options, accessToken)
}

export const isGoogleDriveShelfFile = async (options?: FileUrlParserOptions) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return false
  }
  const resource = await lookupBookshelfResource({ simpleId })
  return resource?.from === 'googledrive'
}
