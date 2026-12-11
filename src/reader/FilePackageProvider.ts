import { FilePackage } from '@foxycape/core/kernal'
import { asApiResult } from '@/api'
import { isRecord } from '@/lib/is'
import { CustomError } from '@/lib/error'
import { ResponseCode } from '@/api/ApiConstants'
import type { IApiClient } from '@/api/IApiClient'
import type { IFilePackageProvider } from './IFilePackageProvider'

export type FilePackageProviderDeps = {
  apiClient: IApiClient
}

const AUTH_CODES = new Set<number>([
  ResponseCode.InvalidAccessToken,
  ResponseCode.AccessTokenExpired,
  ResponseCode.NotLogin,
])

const isAuthCode = (code: unknown) =>
  typeof code === 'number' ? AUTH_CODES.has(code) : AUTH_CODES.has(Number(code))

const toFilePackage = (value: unknown): FilePackage | undefined => {
  if (!isRecord(value)) {
    return undefined
  }
  const filePackage = Object.assign(new FilePackage(), value)
  if (!filePackage.fileUrl && !filePackage.spineFiles?.length) {
    return undefined
  }
  return filePackage
}

export class FilePackageProvider implements IFilePackageProvider {
  constructor(private readonly deps: FilePackageProviderDeps) {}

  /**
   * A download address expires, so every read asks the server.
   * `force` remains for callers that used to bypass the package cache.
   */
  get = async (resourceId: string, _force?: boolean): Promise<FilePackage | undefined> => {
    const id = resourceId.trim()
    if (!id) {
      throw new Error('resourceId is Required')
    }
    const result = asApiResult<unknown>(
      await this.deps.apiClient.get('/reader/datafile/getfilepackage', { resourceId: id }),
    )
    if (!result) {
      throw new Error('request failed ,please retry...')
    }
    if (!result.success) {
      if (isAuthCode(result.code)) {
        return undefined
      }
      throw new CustomError(result.description || result.message || 'Not found file', 'file-not-found')
    }
    const filePackage = toFilePackage(result.data)
    if (!filePackage) {
      throw new CustomError('Not found file', 'file-not-found')
    }
    return filePackage
  }
}
