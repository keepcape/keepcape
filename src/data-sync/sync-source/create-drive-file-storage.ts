import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { withAuthorizedHttpClient, type AuthorizeHttpRequest } from './authorize-http'
import { AliyunDriveFileStorage } from './storage/aliyun-drive/file-storage'
import { wrapAliyunDriveHttpClient } from './storage/aliyun-drive/client'
import { BaiduFileStorage } from './storage/baidu/file-storage'
import { DropboxFileStorage } from './storage/dropbox/file-storage'
import { GoogleDriveFileStorage } from './storage/google-drive/file-storage'
import type { IFileStorage } from './storage/IFileStorage'
import { OneDriveFileStorage } from './storage/one-drive/file-storage'
import { wrapOneDriveHttpClient } from './storage/one-drive/client'
import type { DriveSourceId } from './types'

/** Creates a drive storage instance. Login stays in the caller authorize callback. */
export const createDriveFileStorage = (
  source: DriveSourceId,
  httpClient: IHttpClient,
  authorize: AuthorizeHttpRequest,
  root = 'keepcape',
): IFileStorage => {
  const authorized = withAuthorizedHttpClient(httpClient, authorize)
  if (source === 'google-drive') {
    return new GoogleDriveFileStorage({ httpClient: authorized, root })
  }
  if (source === 'one-drive') {
    return new OneDriveFileStorage({
      httpClient: wrapOneDriveHttpClient(authorized, httpClient),
      root,
    })
  }
  if (source === 'dropbox') {
    return new DropboxFileStorage({ httpClient: authorized, root })
  }
  if (source === 'baidu') {
    return new BaiduFileStorage({ httpClient: authorized, root })
  }
  if (source === 'aliyun-drive') {
    return new AliyunDriveFileStorage({
      httpClient: wrapAliyunDriveHttpClient(authorized, httpClient),
      root,
    })
  }
  throw new Error(`Unsupported drive source: ${source}`)
}
