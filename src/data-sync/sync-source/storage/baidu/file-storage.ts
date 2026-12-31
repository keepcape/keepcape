import { resolveFilePath } from '../../drive-path'
import { baiduHeaders, createBaiduClient, failBaidu, type BaiduClient } from './client'
import { uploadBaiduFile } from './upload'
import type { FileStorageOptions } from '../../types'
import type { IFileStorage } from '../IFileStorage'

/** Baidu Netdisk files at a caller path under `/apps/keepcape/{root}`. */
export class BaiduFileStorage implements IFileStorage {
  private readonly client: BaiduClient

  constructor(options: FileStorageOptions) {
    this.client = createBaiduClient(options)
  }

  hasFile = async (filePath: string) => {
    const meta = await this.client.meta(this.client.fullPath(resolveFilePath(filePath)))
    return Boolean(meta && meta.isdir !== 1)
  }

  downloadFile = async (filePath: string) => {
    const response = await this.downloadResponse(resolveFilePath(filePath))
    return response?.body ?? undefined
  }

  uploadFile = async (filePath: string, body: ReadableStream<Uint8Array>, size: number) => {
    try {
      const path = this.client.fullPath(resolveFilePath(filePath))
      await this.client.ensureParents(path)
      await uploadBaiduFile(this.client, path, body, size)
    } catch (error) {
      await body.cancel().catch(() => undefined)
      throw error
    }
  }

  deleteFile = async (filePath: string) => {
    await this.client.deletePath(this.client.fullPath(resolveFilePath(filePath)))
  }

  private downloadResponse = async (path: string) => {
    const meta = await this.client.meta(this.client.fullPath(path), true)
    if (!meta || meta.isdir === 1) {
      return undefined
    }
    if (!meta.dlink) {
      failBaidu(-1)
    }
    const response = await this.client.httpClient.fetch(meta.dlink, {
      headers: baiduHeaders(),
    })
    if (response.status === 404) {
      await response.body?.cancel()
      return undefined
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`Baidu Netdisk request failed: ${response.status}`)
    }
    return response
  }
}
