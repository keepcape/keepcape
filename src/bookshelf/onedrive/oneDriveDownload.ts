import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IDevice, ILocale } from '@foxycape/core/kernal'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import {
  isOneDriveShelfFile,
  isOneDriveUnauthorized,
  OneDriveAuthError,
  prepareOneDriveDownload,
} from './oneDriveAuth'
import type { BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'

export { isOneDriveShelfFile }

export type OneDriveDownloadDeps = {
  credentials: INetdiskCredentials
  locale: Pick<ILocale, 'getText'>
  device: IDevice
  lookup: BookshelfResourceLookup
}

const oneDriveAuthMessage = (locale: Pick<ILocale, 'getText'>) =>
  locale.getText('bookshelf.importOneDriveAuthFailed', 'Could not authorize OneDrive. Try again.')

/** Run a download with a bearer token, and refresh once when OneDrive rejects it. */
export const withOneDriveAuth = async <T>(
  deps: OneDriveDownloadDeps,
  options: FileUrlParserOptions | undefined,
  run: (prepared: FileUrlParserOptions | undefined) => Promise<T>,
) => {
  try {
    return await run(
      await prepareOneDriveDownload(deps.credentials, deps.lookup, options, false, deps.device),
    )
  } catch (error) {
    if (error instanceof OneDriveAuthError) {
      throw new Error(oneDriveAuthMessage(deps.locale))
    }
    if (!isOneDriveUnauthorized(error) || !(await isOneDriveShelfFile(options, deps.lookup))) {
      throw error
    }
    try {
      return await run(
        await prepareOneDriveDownload(deps.credentials, deps.lookup, options, true, deps.device),
      )
    } catch (retryError) {
      if (retryError instanceof OneDriveAuthError) {
        throw new Error(oneDriveAuthMessage(deps.locale))
      }
      throw retryError
    }
  }
}
