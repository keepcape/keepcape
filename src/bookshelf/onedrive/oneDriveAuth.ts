import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { OauthBinding } from '@/account/OauthBinding'
import { getHostContext, hasHostContext } from '@/hostContext'
import { lookupBookshelfResource } from '@/reader/lookupBookshelfResource'
import { findOauth } from '@/user/userQueries'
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
export const oneDriveAccessToken = async (kind: OneDriveAccountKind, forceRefresh = false) => {
  const account = oneDriveAccount(kind)
  if (!account.supported || !hasHostContext()) {
    return ''
  }
  const { apiClient, account: userAccount } = getHostContext()
  const previous = findOauth(account.platform, 'netdisk')?.accessToken ?? ''
  if (!previous) {
    return ''
  }
  const binding = new OauthBinding({ apiClient, account: userAccount })
  await binding.checkNetdiskAuthorized(account.platform, forceRefresh)
  return findOauth(account.platform, 'netdisk')?.accessToken || previous
}

export const oneDriveRequestOptions = (
  options: FileUrlParserOptions | undefined,
  accessToken: string,
) => {
  const next = Object.assign(new FileUrlParserOptions(), options)
  next.authorizationKey = 'Authorization'
  next.authorizationValue = `Bearer ${accessToken}`
  return next
}

/** Attach a bearer token only when the shelf row came from a supported OneDrive account. */
export const prepareOneDriveDownload = async (
  options?: FileUrlParserOptions,
  forceRefresh = false,
) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return options
  }
  const resource = await lookupBookshelfResource({ simpleId })
  const kind = oneDriveKindForSource(resource?.from)
  if (!kind) {
    return options
  }
  const accessToken = await oneDriveAccessToken(kind, forceRefresh)
  if (!accessToken) {
    throw new OneDriveAuthError()
  }
  return oneDriveRequestOptions(options, accessToken)
}

export const isOneDriveShelfFile = async (options?: FileUrlParserOptions) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return false
  }
  const resource = await lookupBookshelfResource({ simpleId })
  return oneDriveKindForSource(resource?.from) != null
}
