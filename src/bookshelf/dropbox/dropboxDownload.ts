import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { ILocale } from '@foxycape/core/kernal'
import type { INetdisk } from '@/netdisk/INetdisk'
import { isNativeHost } from '../import/nativeNetdisk'
import type { BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'
import {
  DropboxAuthError,
  dropboxShelfFileId,
  isDropboxShelfFile,
  isDropboxUnauthorized,
} from './dropboxAuth'

export { isDropboxShelfFile }

export type DropboxDownloadDeps = {
  dropbox: INetdisk
  locale: Pick<ILocale, 'getText'>
  lookup: BookshelfResourceLookup
}

const dropboxAuthMessage = (locale: Pick<ILocale, 'getText'>) =>
  locale.getText('bookshelf.importDropboxAuthFailed', 'Could not authorize Dropbox. Try again.')

const dropboxDownloadMessage = (locale: Pick<ILocale, 'getText'>) =>
  locale.getText('bookshelf.importDropboxDownloadFailed', 'Could not download from Dropbox.')

/** A fresh Dropbox link for this shelf file. The Chooser link is not stored. */
export const resolveDropboxDownloadUrl = async (
  deps: DropboxDownloadDeps,
  options?: FileUrlParserOptions,
) => {
  const fileId = await dropboxShelfFileId(options, deps.lookup)
  if (!fileId) {
    throw new Error(dropboxAuthMessage(deps.locale))
  }
  try {
    const resolved = await deps.dropbox.resolveDownload?.({
      id: fileId,
      name: '',
      isFolder: false,
      size: 0,
      modifiedAt: '',
    })
    if (!resolved?.url) {
      throw new Error(dropboxDownloadMessage(deps.locale))
    }
    return resolved.url
  } catch (error) {
    if (error instanceof DropboxAuthError || isDropboxUnauthorized(error)) {
      throw new Error(dropboxAuthMessage(deps.locale))
    }
    throw new Error(dropboxDownloadMessage(deps.locale))
  }
}

/** Drop the shelf id so a resolved link is fetched as a normal URL. */
export const dropboxResolvedOptions = (
  options?: FileUrlParserOptions,
  device?: Parameters<typeof isNativeHost>[0],
) => {
  if (!options) {
    return options
  }
  const next = Object.assign(new FileUrlParserOptions(), options)
  next.id = ''
  if (isNativeHost(device)) {
    next.requireCORSProxy = true
  }
  return next
}
