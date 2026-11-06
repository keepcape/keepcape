import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { getHostContext, hasHostContext } from '@/hostContext'
import {
  GoogleDriveAuthError,
  isGoogleDriveShelfFile,
  isGoogleDriveUnauthorized,
  prepareGoogleDriveDownload,
} from './googleDriveAuth'

export { isGoogleDriveShelfFile }

const googleDriveAuthMessage = () => {
  const fallback = 'Could not authorize Google Drive. Try again.'
  if (!hasHostContext()) {
    return fallback
  }
  return getHostContext().locale.getText('bookshelf.importGoogleAuthFailed', fallback)
}

/** Run a download with a bearer token, and refresh once when Google Drive rejects it. */
export const withGoogleDriveAuth = async <T>(
  options: FileUrlParserOptions | undefined,
  run: (prepared: FileUrlParserOptions | undefined) => Promise<T>,
) => {
  try {
    return await run(await prepareGoogleDriveDownload(options))
  } catch (error) {
    if (error instanceof GoogleDriveAuthError) {
      throw new Error(googleDriveAuthMessage())
    }
    if (!isGoogleDriveUnauthorized(error) || !(await isGoogleDriveShelfFile(options))) {
      throw error
    }
    try {
      return await run(await prepareGoogleDriveDownload(options, true))
    } catch (retryError) {
      if (retryError instanceof GoogleDriveAuthError) {
        throw new Error(googleDriveAuthMessage())
      }
      throw retryError
    }
  }
}

/** Cache a remote file. Non-Drive books pass through without an access token. */
export const downloadGoogleDriveFile = async (
  downloadUrl: string,
  cachePath: string,
  options: FileUrlParserOptions | undefined,
  progress: FileUrlParserOptions['fileDownloadingCallback'],
  expectedSize: number,
) => {
  const visitor = getHostContext().fileVisitor
  const download = async (forceRefresh: boolean) => {
    const prepared = await prepareGoogleDriveDownload(options, forceRefresh)
    return visitor.downloadFile(downloadUrl, cachePath, {
      ...prepared,
      ...(expectedSize > 0 ? { fileSize: expectedSize } : {}),
      fileDownloadingCallback: progress,
    })
  }
  try {
    return await download(false)
  } catch (error) {
    if (error instanceof GoogleDriveAuthError) {
      throw new Error(googleDriveAuthMessage())
    }
    if (!isGoogleDriveUnauthorized(error) || !(await isGoogleDriveShelfFile(options))) {
      throw error
    }
    try {
      return await download(true)
    } catch (retryError) {
      if (retryError instanceof GoogleDriveAuthError) {
        throw new Error(googleDriveAuthMessage())
      }
      throw retryError
    }
  }
}
