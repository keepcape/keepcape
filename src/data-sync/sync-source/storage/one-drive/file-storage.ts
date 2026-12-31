import { resolveFilePath } from '../../drive-path'
import { blobContentType, limitStream, streamBody } from '../upload-stream'
import { createOneDriveClient, fail, type OneDriveClient } from './client'
import { oneDriveSimpleLimit, uploadOneDriveSessionStream } from './upload'
import type { FileStorageOptions } from '../../types'
import type { IFileStorage } from '../IFileStorage'

/** OneDrive files at a caller path under the drive root. */
export class OneDriveFileStorage implements IFileStorage {
  private readonly client: OneDriveClient

  constructor(options: FileStorageOptions) {
    this.client = createOneDriveClient(options)
  }

  hasFile = async (filePath: string) => {
    const response = await this.client.httpClient.fetch(this.client.itemUrl(resolveFilePath(filePath)))
    if (response.status === 404) {
      await response.body?.cancel()
      return false
    }
    if (!response.ok) {
      await response.body?.cancel()
      fail(response)
    }
    await response.body?.cancel()
    return true
  }

  downloadFile = async (filePath: string) => {
    const response = await this.contentResponse(resolveFilePath(filePath))
    return response?.body ?? undefined
  }

  uploadFile = async (filePath: string, body: ReadableStream<Uint8Array>, size: number) => {
    try {
      const path = resolveFilePath(filePath)
      if (size > oneDriveSimpleLimit) {
        await uploadOneDriveSessionStream(
          this.client.httpClient,
          `${this.client.itemUrl(path)}:/createUploadSession`,
          body,
          size,
        )
      } else {
        const response = await this.client.httpClient.fetch(
          `${this.client.itemUrl(path)}:/content`,
          streamBody(limitStream(body, size), {
            method: 'PUT',
            headers: { 'Content-Type': blobContentType, 'Content-Length': String(size) },
          }),
        )
        if (!response.ok) {
          await response.body?.cancel()
          fail(response)
        }
        await response.body?.cancel()
      }
    } catch (error) {
      await body.cancel().catch(() => undefined)
      throw error
    }
  }

  deleteFile = async (filePath: string) => {
    const response = await this.client.httpClient.fetch(this.client.itemUrl(resolveFilePath(filePath)), { method: 'DELETE' })
    if (response.status === 404) {
      await response.body?.cancel()
      return
    }
    if (!response.ok) {
      await response.body?.cancel()
      fail(response)
    }
    await response.body?.cancel()
  }

  private contentResponse = async (path: string) => {
    const response = await this.client.httpClient.fetch(`${this.client.itemUrl(path)}:/content`)
    if (response.status === 404) {
      await response.body?.cancel()
      return undefined
    }
    if (!response.ok) {
      await response.body?.cancel()
      fail(response)
    }
    return response
  }
}
