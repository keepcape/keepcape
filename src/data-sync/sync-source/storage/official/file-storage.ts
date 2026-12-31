import { resolveFilePath } from '../../drive-path'
import { blobContentType, limitStream, streamBody } from '../upload-stream'
import { createOfficialClient, failOfficial, type OfficialClient, type OfficialFileStorageOptions } from './client'
import type { IFileStorage } from '../IFileStorage'

/** Official OSS files at a caller path under `/{root}`. */
export class OfficialFileStorage implements IFileStorage {
  private readonly client: OfficialClient

  constructor(options: OfficialFileStorageOptions) {
    this.client = createOfficialClient(options)
  }

  hasFile = async (filePath: string) => this.client.stat(this.client.fullPath(resolveFilePath(filePath)))

  downloadFile = async (filePath: string) => {
    const response = await this.downloadResponse(resolveFilePath(filePath))
    return response?.body ?? undefined
  }

  uploadFile = async (filePath: string, body: ReadableStream<Uint8Array>, size: number) => {
    try {
      const path = this.client.fullPath(resolveFilePath(filePath))
      const uploadUrl = await this.client.putUrl(path, size)
      const response = await this.client.httpClient.fetch(
        uploadUrl,
        streamBody(limitStream(body, size), {
          method: 'PUT',
          headers: {
            'Content-Type': blobContentType,
            'Content-Length': String(size),
          },
        }),
      )
      await response.body?.cancel()
      if (!response.ok) {
        failOfficial(response.status)
      }
    } catch (error) {
      await body.cancel().catch(() => undefined)
      throw error
    }
  }

  deleteFile = async (filePath: string) => {
    await this.client.deletePath(this.client.fullPath(resolveFilePath(filePath)))
  }

  private downloadResponse = async (path: string) => {
    const url = await this.client.getUrl(this.client.fullPath(path))
    if (!url) {
      return undefined
    }
    const response = await this.client.httpClient.fetch(url)
    if (response.status === 404) {
      await response.body?.cancel()
      return undefined
    }
    if (!response.ok) {
      await response.body?.cancel()
      failOfficial(response.status)
    }
    return response
  }
}
