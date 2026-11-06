import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { OauthBinding } from '@/account/OauthBinding'
import { getHostContext, hasHostContext } from '@/hostContext'
import { lookupBookshelfResource } from '@/reader/lookupBookshelfResource'
import { findOauth } from '@/user/userQueries'

export class DropboxAuthError extends Error {
  constructor() {
    super('Could not authorize Dropbox')
    this.name = 'DropboxAuthError'
  }
}

/** The token cannot list files until Dropbox is authorized with files.metadata.read. */
export class DropboxScopeError extends Error {
  constructor() {
    super('Could not authorize Dropbox')
    this.name = 'DropboxScopeError'
  }
}

export const isDropboxUnauthorized = (error: unknown) => {
  if (error instanceof DropboxScopeError) {
    return false
  }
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

/** Dropbox returns this when the token is missing files.metadata.read. */
export const isDropboxInsufficientScope = (body: unknown) => {
  if (!body || typeof body !== 'object') {
    return false
  }
  const record = body as { error?: unknown; error_summary?: unknown }
  const error = record.error
  if (error && typeof error === 'object' && '.tag' in error) {
    const tag = (error as { '.tag'?: unknown })['.tag']
    if (tag === 'insufficient_scope') {
      return true
    }
  }
  return typeof record.error_summary === 'string' && record.error_summary.startsWith('insufficient_scope')
}

/** Access token for the signed-in account. The refresh token stays on the server. */
export const dropboxAccessToken = async (forceRefresh = false) => {
  if (!hasHostContext()) {
    return ''
  }
  const { apiClient, account } = getHostContext()
  const previous = findOauth('dropbox', 'netdisk')?.accessToken ?? ''
  if (!previous) {
    return ''
  }
  const binding = new OauthBinding({ apiClient, account })
  await binding.checkNetdiskAuthorized('dropbox', forceRefresh)
  return findOauth('dropbox', 'netdisk')?.accessToken || previous
}

export const isDropboxShelfFile = async (options?: FileUrlParserOptions) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return false
  }
  const resource = await lookupBookshelfResource({ simpleId })
  return resource?.from === 'dropbox'
}

export const dropboxShelfFileId = async (options?: FileUrlParserOptions) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return ''
  }
  const resource = await lookupBookshelfResource({ simpleId })
  if (resource?.from !== 'dropbox') {
    return ''
  }
  return resource.customFileId?.trim() ?? ''
}
