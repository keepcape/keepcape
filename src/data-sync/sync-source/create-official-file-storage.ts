import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { withAuthorizedHttpClient, type AuthorizeHttpRequest } from './authorize-http'
import type { IFileStorage } from './storage/IFileStorage'
import { wrapOfficialHttpClient } from './storage/official/client'
import { OfficialFileStorage } from './storage/official/file-storage'

export type CreateOfficialFileStorageOptions = {
  apiBaseUrl: string
  root?: string
}

/** Official OSS bytes. Account credentials stay in the caller authorize callback. */
export const createOfficialFileStorage = (
  options: CreateOfficialFileStorageOptions,
  httpClient: IHttpClient,
  authorize: AuthorizeHttpRequest,
): IFileStorage => {
  const authorized = withAuthorizedHttpClient(httpClient, authorize)
  return new OfficialFileStorage({
    apiBaseUrl: options.apiBaseUrl,
    root: options.root,
    httpClient: wrapOfficialHttpClient(authorized, httpClient, options.apiBaseUrl),
  })
}
