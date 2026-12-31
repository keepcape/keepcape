import { resolveRoot } from '../../drive-path'
import type { DriveRequest } from '../../request'
import type { FileStorageOptions } from '../../types'

const encodePath = (segments: string[]) => segments.map((segment) => encodeURIComponent(segment)).join('/')

export const fail = (response: Response): never => {
  throw new Error(`OneDrive request failed: ${response.status}`)
}

export type OneDriveClient = {
  request: DriveRequest
  itemUrl: (path: string) => string
}

/** One OneDrive client. File storage and listing share it when both are open. */
export const createOneDriveClient = (options: FileStorageOptions): OneDriveClient => {
  const request = options.request
  const root = resolveRoot(options.root)
  const itemUrl = (path: string) =>
    `https://graph.microsoft.com/v1.0/me/drive/root:/${encodePath([...root, ...path.split('/').filter(Boolean)])}`
  return { request, itemUrl }
}
