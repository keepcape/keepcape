import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { getHostContext, hasHostContext } from '@/hostContext'
import {
  isOneDriveShelfFile,
  isOneDriveUnauthorized,
  OneDriveAuthError,
  prepareOneDriveDownload,
} from './oneDriveAuth'

export { isOneDriveShelfFile }

const oneDriveAuthMessage = () => {
  const fallback = 'Could not authorize OneDrive. Try again.'
  if (!hasHostContext()) {
    return fallback
  }
  return getHostContext().locale.getText('bookshelf.importOneDriveAuthFailed', fallback)
}

/** Run a download with a bearer token, and refresh once when OneDrive rejects it. */
export const withOneDriveAuth = async <T>(
  options: FileUrlParserOptions | undefined,
  run: (prepared: FileUrlParserOptions | undefined) => Promise<T>,
) => {
  try {
    return await run(await prepareOneDriveDownload(options))
  } catch (error) {
    if (error instanceof OneDriveAuthError) {
      throw new Error(oneDriveAuthMessage())
    }
    if (!isOneDriveUnauthorized(error) || !(await isOneDriveShelfFile(options))) {
      throw error
    }
    try {
      return await run(await prepareOneDriveDownload(options, true))
    } catch (retryError) {
      if (retryError instanceof OneDriveAuthError) {
        throw new Error(oneDriveAuthMessage())
      }
      throw retryError
    }
  }
}
