import {
  DropboxFileStorage,
  GoogleDriveFileStorage,
  OneDriveFileStorage,
  type IFileStorage,
} from './sync-source'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import type { OauthPlatform } from '@/user/types'
import { createNetdiskRequest } from './createNetdiskRequest'

export type DriveSourceId = 'google-drive' | 'one-drive' | 'dropbox'

const oauthPlatformOf = (source: DriveSourceId): OauthPlatform => {
  if (source === 'google-drive') {
    return 'google'
  }
  if (source === 'one-drive') {
    return 'microsoft'
  }
  return 'dropbox'
}

/** Creates a drive storage instance. Login stays in reader credentials. */
export const createDriveFileStorage = (
  source: DriveSourceId,
  credentials: INetdiskCredentials,
  root = 'keepcape',
): IFileStorage => {
  const request = createNetdiskRequest(credentials, oauthPlatformOf(source))
  if (source === 'google-drive') {
    return new GoogleDriveFileStorage({ request, root })
  }
  if (source === 'one-drive') {
    return new OneDriveFileStorage({ request, root })
  }
  return new DropboxFileStorage({ request, root })
}
