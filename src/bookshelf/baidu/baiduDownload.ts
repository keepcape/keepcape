import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { ILocale } from '@foxycape/core/kernal'
import type { INetdisk } from '@/netdisk/INetdisk'
import { nativeBaiduDownloadOptions } from './baidu'
import { BaiduAuthError, baiduShelfFileId, isBaiduShelfFile, isBaiduUnauthorized } from './baiduAuth'
import type { BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'

export { isBaiduShelfFile }

export type BaiduDownloadDeps = {
  baidu: INetdisk
  locale: Pick<ILocale, 'getText'>
  lookup: BookshelfResourceLookup
}

const baiduAuthMessage = (locale: Pick<ILocale, 'getText'>) =>
  locale.getText('bookshelf.importBaiduAuthFailed', 'Could not authorize Baidu Netdisk. Try again.')

const baiduDownloadMessage = (locale: Pick<ILocale, 'getText'>) =>
  locale.getText('bookshelf.importBaiduDownloadFailed', 'Could not download from Baidu Netdisk.')

/** A fresh Baidu download link for this shelf file. The link is not stored. */
export const resolveBaiduDownloadUrl = async (
  deps: BaiduDownloadDeps,
  options?: FileUrlParserOptions,
) => {
  const fileId = await baiduShelfFileId(options, deps.lookup)
  if (!fileId) {
    throw new Error(baiduAuthMessage(deps.locale))
  }
  try {
    const resolved = await deps.baidu.resolveDownload?.({
      id: fileId,
      name: '',
      isFolder: false,
      size: 0,
      modifiedAt: '',
      fsId: fileId,
    })
    if (!resolved?.url) {
      throw new Error(baiduDownloadMessage(deps.locale))
    }
    return resolved.url
  } catch (error) {
    if (error instanceof BaiduAuthError || isBaiduUnauthorized(error)) {
      throw new Error(baiduAuthMessage(deps.locale))
    }
    throw new Error(baiduDownloadMessage(deps.locale))
  }
}

/** Drop the shelf id so a resolved link is fetched as a normal URL. */
export const baiduResolvedOptions = (
  options?: FileUrlParserOptions,
  device?: Parameters<typeof nativeBaiduDownloadOptions>[0],
) => {
  const next = Object.assign(new FileUrlParserOptions(), options, nativeBaiduDownloadOptions(device))
  next.id = ''
  return next
}
