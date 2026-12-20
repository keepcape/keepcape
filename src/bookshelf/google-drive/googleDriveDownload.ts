import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IDevice, ILocale } from '@foxycape/core/kernal'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import {
  GoogleDriveAuthError,
  isGoogleDriveShelfFile,
  isGoogleDriveUnauthorized,
  prepareGoogleDriveDownload,
} from './googleDriveAuth'
import type { BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'

export { isGoogleDriveShelfFile }

export type GoogleDriveDownloadDeps = {
  credentials: INetdiskCredentials
  locale: Pick<ILocale, 'getText'>
  device: IDevice
  lookup: BookshelfResourceLookup
}

const googleDriveAuthMessage = (locale: Pick<ILocale, 'getText'>) =>
  locale.getText('bookshelf.importGoogleAuthFailed', 'Could not authorize Google Drive. Try again.')

/** Run a download with a bearer token, and refresh once when Google Drive rejects it. */
export const withGoogleDriveAuth = async <T>(
  deps: GoogleDriveDownloadDeps,
  options: FileUrlParserOptions | undefined,
  run: (prepared: FileUrlParserOptions | undefined) => Promise<T>,
) => {
  try {
    return await run(
      await prepareGoogleDriveDownload(deps.credentials, deps.lookup, options, false, deps.device),
    )
  } catch (error) {
    if (error instanceof GoogleDriveAuthError) {
      throw new Error(googleDriveAuthMessage(deps.locale))
    }
    if (!isGoogleDriveUnauthorized(error) || !(await isGoogleDriveShelfFile(options, deps.lookup))) {
      throw error
    }
    try {
      return await run(
        await prepareGoogleDriveDownload(deps.credentials, deps.lookup, options, true, deps.device),
      )
    } catch (retryError) {
      if (retryError instanceof GoogleDriveAuthError) {
        throw new Error(googleDriveAuthMessage(deps.locale))
      }
      throw retryError
    }
  }
}
