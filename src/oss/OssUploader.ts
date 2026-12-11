import { combineUrlSegments } from '@foxycape/core/kernal/common/url'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { HttpClientOptions } from '@foxycape/core/kernal/network/IHttpClient'
import { asApiResult } from '@/api'
import { isRecord } from '@/lib/is'
import type { IApiClient } from '@/api/IApiClient'
import type { IGlobalWorker } from '@/workers'
import type { IOssUploader } from './IOssUploader'
import type { FileType, UploadResult, UploadResultData } from './types'

export type OssUploaderDeps = {
  apiClient: IApiClient
  globalWorker: IGlobalWorker
}

type OssPolicy = Record<string, unknown> & {
  fileUrl?: string
  fileCdnUrl?: string
  requireUpload?: boolean
  key?: string
  dir?: string
  accessid?: string
  policy?: string
  signature?: string
  expire?: string
  callback?: string
  host?: string
  variables?: Record<string, unknown>
  width?: number
  height?: number
}

const asPolicy = (value: unknown): OssPolicy | undefined => {
  if (!isRecord(value)) {
    return undefined
  }
  return value as OssPolicy
}

/**
 * Official OSS uploader: getpolicy, skip when the object already exists, otherwise form-POST to the bucket.
 */
export class OssUploader implements IOssUploader {
  constructor(private readonly deps: OssUploaderDeps) {}

  upload = async (
    fileName: string,
    data: Blob,
    fileType: FileType,
    options?: HttpClientOptions,
    localId?: string,
  ): Promise<UploadResult> => {
    const [fileToken, clientResourceId] = await this.deps.globalWorker.computeHashes(data, [
      { algorithm: 'MD5' },
      { algorithm: 'SHA-1' },
    ])
    const policyResult = asApiResult<OssPolicy>(
      await this.deps.apiClient.post(
        '/reader/oss/getpolicy',
        {
          fileName,
          fileToken,
          clientResourceId,
          fileType: fileType ?? '',
          localId: localId ?? '',
        },
        true,
        undefined,
        options,
      ),
    )
    if (!policyResult) {
      throw new Error('Failed get upload link')
    }
    if (!policyResult.success) {
      return {
        success: false,
        description: policyResult.description,
        code: policyResult.code,
      }
    }

    const policy = asPolicy(policyResult.data)
    if (!policy) {
      throw new Error('Failed get upload link')
    }

    let uploaded: UploadResultData = {}
    if (policy.fileUrl && !policy.requireUpload) {
      uploaded = { ...policy }
    } else {
      const relativePath =
        (typeof policy.key === 'string' && policy.key) ||
        `${typeof policy.dir === 'string' ? policy.dir : ''}${getRandomId()}${getExtension(fileName)}`
      const parameters: Record<string, unknown> = {
        OSSAccessKeyId: policy.accessid,
        policy: policy.policy,
        signature: policy.signature,
        key: relativePath,
        expire: policy.expire,
        callback: policy.callback,
      }
      if (policy.variables && isRecord(policy.variables)) {
        for (const [key, value] of Object.entries(policy.variables)) {
          parameters[key] = value
        }
      }
      const host = typeof policy.host === 'string' ? policy.host : ''
      if (!host) {
        throw new Error('Failed get upload link')
      }
      const uploadResult = await this.deps.apiClient.post(
        host,
        parameters,
        false,
        [{ file: data, fileName, name: 'file' }],
        options,
      )
      const uploadedRecord = isRecord(uploadResult) ? uploadResult : undefined
      const status = typeof uploadedRecord?.status === 'string' ? uploadedRecord.status : ''
      if (status.toLowerCase() === 'ok' || uploadedRecord?.success === true) {
        uploaded = {
          fileUrl: policy.fileUrl || combineUrlSegments(host, relativePath),
          fileCdnUrl: policy.fileCdnUrl,
          ...(uploadedRecord as UploadResultData),
        }
      }
    }

    return {
      success: !!policyResult.success,
      description: policyResult.description,
      code: policyResult.code,
      data: {
        ...uploaded,
        fileToken,
        clientResourceId,
      },
    }
  }

  exists = async (key: string, timeout?: number) => {
    return this.deps.apiClient.get('/reader/oss/exists', { key }, false, {
      timeout: timeout ?? 10_000,
    })
  }

  revokeContent = async (remoteResourceIds: string, options?: HttpClientOptions): Promise<UploadResult> => {
    const result = asApiResult<UploadResultData>(
      await this.deps.apiClient.post(
        '/reader/oss/revokecontent',
        { remoteResourceIds },
        true,
        undefined,
        options,
      ),
    )
    if (!result) {
      return { success: false, description: 'Failed to remove the cloud file' }
    }
    return {
      success: !!result.success,
      description: result.description,
      code: result.code,
      data: result.data,
    }
  }
}
