import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import { lookupBookshelfResource, type BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'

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

/** Access token stored on this device. The refresh token stays on the server. */
export const dropboxAccessToken = async (credentials: INetdiskCredentials, forceRefresh = false) =>
  credentials.readAccessToken('dropbox', forceRefresh)

export const isDropboxShelfFile = async (
  options: FileUrlParserOptions | undefined,
  lookup: BookshelfResourceLookup,
) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return false
  }
  const resource = await lookupBookshelfResource({ simpleId }, lookup)
  return resource?.from === 'dropbox'
}

export const dropboxShelfFileId = async (
  options: FileUrlParserOptions | undefined,
  lookup: BookshelfResourceLookup,
) => {
  const simpleId = options?.id?.trim()
  if (!simpleId) {
    return ''
  }
  const resource = await lookupBookshelfResource({ simpleId }, lookup)
  if (resource?.from !== 'dropbox') {
    return ''
  }
  return resource.customFileId?.trim() ?? ''
}
