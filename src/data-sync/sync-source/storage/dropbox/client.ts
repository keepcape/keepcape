import { resolveRoot } from '../../drive-path'
import type { DriveRequest } from '../../request'
import type { FileStorageOptions } from '../../types'

export type DropboxClient = {
  request: DriveRequest
  fullPath: (path: string) => string
  missing: (response: Response) => Promise<boolean>
}

/** One Dropbox client. File storage and listing share it when both are open. */
export const createDropboxClient = (options: FileStorageOptions): DropboxClient => {
  const request = options.request
  const root = resolveRoot(options.root)
  const fullPath = (path: string) => {
    const suffix = path.split('/').filter(Boolean).join('/')
    const prefix = `/${root.join('/')}`
    return suffix ? `${prefix}/${suffix}` : prefix
  }
  const missing = async (response: Response) => {
    const text = await response.text()
    if (response.status === 409 && text.includes('not_found')) {
      return true
    }
    throw new Error(`Dropbox request failed: ${response.status}`)
  }
  return { request, fullPath, missing }
}
