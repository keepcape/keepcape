import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { withAuthorizedHttpClient, type AuthorizeHttpRequest } from './authorize-http'
import type { IFileStorage } from './storage/IFileStorage'
import { WebdavFileStorage } from './storage/webdav/file-storage'

export type CreateWebdavFileStorageOptions = {
  baseUrl: string
  root?: string
}

/** WebDAV bytes. Account credentials stay in the caller authorize callback. */
export const createWebdavFileStorage = (
  options: CreateWebdavFileStorageOptions,
  httpClient: IHttpClient,
  authorize: AuthorizeHttpRequest,
): IFileStorage => {
  const authorized = withAuthorizedHttpClient(httpClient, authorize)
  return new WebdavFileStorage({
    baseUrl: options.baseUrl,
    root: options.root,
    httpClient: authorized,
  })
}
