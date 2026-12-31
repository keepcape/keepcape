import { resolveFilePath } from '../../drive-path'
import { limitStream, streamBody } from '../upload-stream'
import { createDropboxClient, type DropboxClient } from './client'
import { headerJson, needsDropboxSession, uploadDropboxSessionStream } from './upload'
import type { FileStorageOptions } from '../../types'
import type { IFileStorage } from '../IFileStorage'

/** Dropbox files at a caller path under the drive root. */
export class DropboxFileStorage implements IFileStorage {
  private readonly client: DropboxClient

  constructor(options: FileStorageOptions) {
    this.client = createDropboxClient(options)
  }

  hasFile = async (filePath: string) => {
    const response = await this.client.httpClient.fetch('https://api.dropboxapi.com/2/files/get_metadata', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: this.client.fullPath(resolveFilePath(filePath)) }),
    })
    if (response.status === 409) {
      return !(await this.client.missing(response))
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`Dropbox request failed: ${response.status}`)
    }
    await response.body?.cancel()
    return true
  }

  downloadFile = async (filePath: string) => {
    const response = await this.downloadResponse(resolveFilePath(filePath))
    return response?.body ?? undefined
  }

  uploadFile = async (filePath: string, body: ReadableStream<Uint8Array>, size: number) => {
    try {
      const path = resolveFilePath(filePath)
      if (needsDropboxSession(size)) {
        await uploadDropboxSessionStream(this.client.httpClient, this.client.fullPath(path), body, size)
      } else {
        const response = await this.client.httpClient.fetch(
          'https://content.dropboxapi.com/2/files/upload',
          streamBody(limitStream(body, size), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/octet-stream',
              'Content-Length': String(size),
              'Dropbox-API-Arg': headerJson({ path: this.client.fullPath(path), mode: 'overwrite', mute: true }),
            },
          }),
        )
        if (!response.ok) {
          await response.body?.cancel()
          throw new Error(`Dropbox request failed: ${response.status}`)
        }
        await response.body?.cancel()
      }
    } catch (error) {
      await body.cancel().catch(() => undefined)
      throw error
    }
  }

  deleteFile = async (filePath: string) => {
    const response = await this.client.httpClient.fetch('https://api.dropboxapi.com/2/files/delete_v2', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: this.client.fullPath(resolveFilePath(filePath)) }),
    })
    if (response.status === 409) {
      if (await this.client.missing(response)) {
        return
      }
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`Dropbox request failed: ${response.status}`)
    }
    await response.body?.cancel()
  }

  private downloadResponse = async (path: string) => {
    const response = await this.client.httpClient.fetch('https://content.dropboxapi.com/2/files/download', {
      method: 'POST',
      headers: { 'Dropbox-API-Arg': headerJson({ path: this.client.fullPath(path) }) },
    })
    if (response.status === 409) {
      if (await this.client.missing(response)) {
        return undefined
      }
    }
    if (!response.ok) {
      await response.body?.cancel()
      throw new Error(`Dropbox request failed: ${response.status}`)
    }
    return response
  }
}
