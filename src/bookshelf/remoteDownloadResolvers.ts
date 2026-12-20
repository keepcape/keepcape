import { resolveBaiduDownloadUrl, baiduResolvedOptions, isBaiduShelfFile } from './baidu/baiduDownload'
import { resolveDropboxDownloadUrl, dropboxResolvedOptions, isDropboxShelfFile } from './dropbox/dropboxDownload'
import { withGoogleDriveAuth } from './google-drive/googleDriveDownload'
import { withOneDriveAuth } from './onedrive/oneDriveDownload'
import type { RemoteDownloadResolver } from '@/reader/RemoteDownloadResolver'
import type { BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'
import type { IDevice, ILocale } from '@foxycape/core/kernal'
import type { INetdisk } from '@/netdisk/INetdisk'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'

export type RemoteDownloadResolverDeps = {
  lookup?: BookshelfResourceLookup
  device: IDevice
  locale: Pick<ILocale, 'getText'>
  credentials: INetdiskCredentials
  baidu: INetdisk
  dropbox: INetdisk
}

/** Baidu, Dropbox, Google Drive, and OneDrive, in the order the file parser used to call them. */
export const createRemoteDownloadResolvers = (
  deps: RemoteDownloadResolverDeps,
): RemoteDownloadResolver[] => {
  const lookup = deps.lookup
  if (!lookup) {
    return []
  }
  return [
  {
    prepareDirectFetch: async (options) => {
      if (!(await isDropboxShelfFile(options, lookup))) {
        return undefined
      }
      return {
        url: await resolveDropboxDownloadUrl(
          { dropbox: deps.dropbox, locale: deps.locale, lookup },
          options,
        ),
        options: dropboxResolvedOptions(options, deps.device),
      }
    },
  },
  {
    prepareDirectFetch: async (options) => {
      if (!(await isBaiduShelfFile(options, lookup))) {
        return undefined
      }
      return {
        url: await resolveBaiduDownloadUrl(
          { baidu: deps.baidu, locale: deps.locale, lookup },
          options,
        ),
        options: baiduResolvedOptions(options, deps.device),
      }
    },
  },
  {
    authorize: (options, run) =>
      withGoogleDriveAuth(
        {
          credentials: deps.credentials,
          locale: deps.locale,
          device: deps.device,
          lookup,
        },
        options,
        run,
      ),
  },
  {
    authorize: (options, run) =>
      withOneDriveAuth(
        {
          credentials: deps.credentials,
          locale: deps.locale,
          device: deps.device,
          lookup,
        },
        options,
        run,
      ),
  },
  ]
}
