import { resolveFilePath } from '../../drive-path'
import { createAliyunDriveClient, type AliyunDriveClient } from './client'
import { uploadAliyunDriveFile } from './upload'
import type { FileStorageOptions } from '../../types'
import type { IFileStorage } from '../IFileStorage'

const asRecord = (body: unknown) => (body && typeof body === 'object' ? (body as Record<string, unknown>) : undefined)

/** Aliyun Drive files at a caller path under `/{root}`. */
export class AliyunDriveFileStorage implements IFileStorage {
  private readonly client: AliyunDriveClient

  constructor(options: FileStorageOptions) {
    this.client = createAliyunDriveClient(options)
  }

  hasFile = async (filePath: string) => {
    const file = await this.client.getByPath(this.client.fullPath(resolveFilePath(filePath)))
    return file?.type === 'file'
  }

  downloadFile = async (filePath: string) => {
    const response = await this.downloadResponse(resolveFilePath(filePath))
    return response?.body ?? undefined
  }

  uploadFile = async (filePath: string, body: ReadableStream<Uint8Array>, size: number) => {
    try {
      const path = resolveFilePath(filePath)
      const fullPath = this.client.fullPath(path)
      const parentId = await this.client.ensureParents(fullPath)
      const existing = await this.client.getByPath(fullPath)
      if (existing?.type === 'file') {
        await this.client.deleteFile(existing.fileId)
      }
      const name = path.split('/').filter(Boolean).at(-1)
      if (!name) {
        throw new Error('Aliyun Drive file name is missing')
      }
      await uploadAliyunDriveFile(this.client, parentId, name, body, size)
    } catch (error) {
      await body.cancel().catch(() => undefined)
      throw error
    }
  }

  deleteFile = async (filePath: string) => {
    const file = await this.client.getByPath(this.client.fullPath(resolveFilePath(filePath)))
    if (!file) {
      return
    }
    await this.client.deleteFile(file.fileId)
  }

  private downloadResponse = async (path: string) => {
    const file = await this.client.getByPath(this.client.fullPath(path))
    if (!file || file.type !== 'file') {
      return undefined
    }
    const link = await this.client.postJson('/adrive/v1.0/openFile/getDownloadUrl', {
      drive_id: await this.client.driveId(),
      file_id: file.fileId,
    })
    const url = asRecord(link)?.url
    if (typeof url !== 'string' || !url) {
      throw new Error('Aliyun Drive request failed: download url is missing')
    }
    const response = await this.client.httpClient.fetch(url)
    if (response.status === 404) {
      await response.body?.cancel()
      return undefined
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`Aliyun Drive request failed: ${response.status}`)
    }
    return response
  }
}
