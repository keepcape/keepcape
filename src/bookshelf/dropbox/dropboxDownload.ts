import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { getHostContext, hasHostContext } from '@/hostContext'
import { isNativeHost } from '../import/nativeNetdisk'
import { dropboxTemporaryLink } from './dropbox'
import {
  DropboxAuthError,
  dropboxShelfFileId,
  isDropboxShelfFile,
  isDropboxUnauthorized,
} from './dropboxAuth'

export { isDropboxShelfFile }

const dropboxAuthMessage = () => {
  const fallback = 'Could not authorize Dropbox. Try again.'
  if (!hasHostContext()) {
    return fallback
  }
  return getHostContext().locale.getText('bookshelf.importDropboxAuthFailed', fallback)
}

const dropboxDownloadMessage = () => {
  const fallback = 'Could not download from Dropbox.'
  if (!hasHostContext()) {
    return fallback
  }
  return getHostContext().locale.getText('bookshelf.importDropboxDownloadFailed', fallback)
}

/** A fresh Dropbox link for this shelf file. The Chooser link is not stored. */
export const resolveDropboxDownloadUrl = async (options?: FileUrlParserOptions) => {
  const fileId = await dropboxShelfFileId(options)
  if (!fileId) {
    throw new Error(dropboxAuthMessage())
  }
  try {
    return await dropboxTemporaryLink(fileId)
  } catch (error) {
    if (error instanceof DropboxAuthError || isDropboxUnauthorized(error)) {
      throw new Error(dropboxAuthMessage())
    }
    throw new Error(dropboxDownloadMessage())
  }
}

/** Drop the shelf id so a resolved link is fetched as a normal URL. */
export const dropboxResolvedOptions = (options?: FileUrlParserOptions) => {
  if (!options) {
    return options
  }
  const next = Object.assign(new FileUrlParserOptions(), options)
  next.id = ''
  if (isNativeHost()) {
    next.requireCORSProxy = true
  }
  return next
}
