import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { getHostContext, hasHostContext } from '@/hostContext'
import { baiduTemporaryLink, nativeBaiduDownloadOptions } from './baidu'
import { BaiduAuthError, baiduShelfFileId, isBaiduShelfFile, isBaiduUnauthorized } from './baiduAuth'

export { isBaiduShelfFile }

const baiduAuthMessage = () => {
  const fallback = 'Could not authorize Baidu Netdisk. Try again.'
  if (!hasHostContext()) {
    return fallback
  }
  return getHostContext().locale.getText('bookshelf.importBaiduAuthFailed', fallback)
}

const baiduDownloadMessage = () => {
  const fallback = 'Could not download from Baidu Netdisk.'
  if (!hasHostContext()) {
    return fallback
  }
  return getHostContext().locale.getText('bookshelf.importBaiduDownloadFailed', fallback)
}

/** A fresh Baidu download link for this shelf file. The link is not stored. */
export const resolveBaiduDownloadUrl = async (options?: FileUrlParserOptions) => {
  const fileId = await baiduShelfFileId(options)
  if (!fileId) {
    throw new Error(baiduAuthMessage())
  }
  try {
    return await baiduTemporaryLink(fileId)
  } catch (error) {
    if (error instanceof BaiduAuthError || isBaiduUnauthorized(error)) {
      throw new Error(baiduAuthMessage())
    }
    throw new Error(baiduDownloadMessage())
  }
}

/** Drop the shelf id so a resolved link is fetched as a normal URL. */
export const baiduResolvedOptions = (options?: FileUrlParserOptions) => {
  const next = Object.assign(new FileUrlParserOptions(), options, nativeBaiduDownloadOptions())
  next.id = ''
  return next
}
