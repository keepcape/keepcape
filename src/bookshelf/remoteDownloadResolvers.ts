import { resolveBaiduDownloadUrl, baiduResolvedOptions, isBaiduShelfFile } from './baidu/baiduDownload'
import { resolveDropboxDownloadUrl, dropboxResolvedOptions, isDropboxShelfFile } from './dropbox/dropboxDownload'
import { withGoogleDriveAuth } from './google-drive/googleDriveDownload'
import { withOneDriveAuth } from './onedrive/oneDriveDownload'
import type { RemoteDownloadResolver } from '@/reader/RemoteDownloadResolver'

/** Baidu, Dropbox, Google Drive, and OneDrive, in the order the file parser used to call them. */
export const createRemoteDownloadResolvers = (): RemoteDownloadResolver[] => [
  {
    prepareDirectFetch: async (options) => {
      if (!(await isDropboxShelfFile(options))) {
        return undefined
      }
      return {
        url: await resolveDropboxDownloadUrl(options),
        options: dropboxResolvedOptions(options),
      }
    },
  },
  {
    prepareDirectFetch: async (options) => {
      if (!(await isBaiduShelfFile(options))) {
        return undefined
      }
      return {
        url: await resolveBaiduDownloadUrl(options),
        options: baiduResolvedOptions(options),
      }
    },
  },
  { authorize: withGoogleDriveAuth },
  { authorize: withOneDriveAuth },
]
