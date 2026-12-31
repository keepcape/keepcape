import { resolveFilePath } from '../../drive-path'
import { blobContentType, bytesStream, chainStreams, limitStream, streamBody } from '../upload-stream'
import { createGoogleDriveClient, escapeQuery, fail, folderMime, type GoogleDriveClient } from './client'
import { googleSimpleLimit, uploadGoogleResumableStream } from './upload'
import type { FileStorageOptions } from '../../types'
import type { IFileStorage } from '../IFileStorage'

type FileTarget = {
  name: string
  parentId: string
  fileId?: string
}

/** Google Drive files at a caller path. */
export class GoogleDriveFileStorage implements IFileStorage {
  private readonly client: GoogleDriveClient

  constructor(options: FileStorageOptions) {
    this.client = createGoogleDriveClient(options)
  }

  hasFile = async (filePath: string) => Boolean((await this.locate(resolveFilePath(filePath), false))?.fileId)

  downloadFile = async (filePath: string) => {
    const response = await this.openMedia(resolveFilePath(filePath))
    return response?.body ?? undefined
  }

  uploadFile = async (filePath: string, body: ReadableStream<Uint8Array>, size: number) => {
    try {
      const path = resolveFilePath(filePath)
      const target = await this.requireTarget(path)
      if (size > googleSimpleLimit) {
        await uploadGoogleResumableStream(this.client.httpClient, this.resumableTarget(target, blobContentType), body, size)
      } else if (target.fileId) {
        const response = await this.client.httpClient.fetch(
          `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(target.fileId)}?uploadType=media`,
          streamBody(limitStream(body, size), {
            method: 'PATCH',
            headers: { 'Content-Type': blobContentType, 'Content-Length': String(size) },
          }),
        )
        if (!response.ok) {
          await response.body?.cancel()
          fail(response)
        }
        await response.body?.cancel()
      } else {
        await this.uploadNew(target, body, size)
      }
    } catch (error) {
      await body.cancel().catch(() => undefined)
      throw error
    }
  }

  deleteFile = async (filePath: string) => {
    const target = await this.locate(resolveFilePath(filePath), false)
    if (!target?.fileId) {
      return
    }
    const response = await this.client.httpClient.fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(target.fileId)}`,
      { method: 'DELETE' },
    )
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

  private findFile = async (parentId: string, name: string) => {
    const files = await this.client.listFiles(
      `'${escapeQuery(parentId)}' in parents and name = '${escapeQuery(name)}' and trashed = false`,
    )
    const usable = files.filter((file) => file.mimeType !== folderMime)
    usable.sort((left, right) => (left.createdTime ?? '').localeCompare(right.createdTime ?? ''))
    return usable[0]
  }

  private locate = async (path: string, createParents: boolean): Promise<FileTarget | undefined> => {
    const segments = path.split('/').filter(Boolean)
    const name = segments.pop()
    if (!name) {
      return undefined
    }
    const parentId = await this.client.locateParent(segments, createParents)
    if (!parentId) {
      return undefined
    }
    const file = await this.findFile(parentId, name)
    return { name, parentId, fileId: file?.id }
  }

  private requireTarget = async (path: string) => {
    const target = await this.locate(path, true)
    if (!target) {
      throw new Error('Google Drive folder is missing')
    }
    return target
  }

  private resumableTarget = (target: FileTarget, mimeType: string) =>
    target.fileId
      ? { id: target.fileId, mimeType }
      : { name: target.name, parents: [target.parentId], mimeType }

  private openMedia = async (path: string) => {
    const target = await this.locate(path, false)
    if (!target?.fileId) {
      return undefined
    }
    const response = await this.client.httpClient.fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(target.fileId)}?alt=media`,
    )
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

  private uploadNew = async (target: FileTarget, body: ReadableStream<Uint8Array>, size: number) => {
    if (size > googleSimpleLimit) {
      await uploadGoogleResumableStream(this.client.httpClient, this.resumableTarget(target, blobContentType), body, size)
      return undefined
    }
    const boundary = `keepcape${Date.now().toString(16)}${Math.random().toString(16).slice(2)}`
    const encoder = new TextEncoder()
    const metadata = { name: target.name, parents: [target.parentId], mimeType: blobContentType }
    const head = encoder.encode(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n--${boundary}\r\nContent-Type: ${blobContentType}\r\n\r\n`,
    )
    const tail = encoder.encode(`\r\n--${boundary}--`)
    const response = await this.client.httpClient.fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart',
      streamBody(chainStreams([bytesStream(head), limitStream(body, size), bytesStream(tail)]), {
        method: 'POST',
        headers: {
          'Content-Type': `multipart/related; boundary=${boundary}`,
          'Content-Length': String(head.byteLength + size + tail.byteLength),
        },
      }),
    )
    if (!response.ok) {
      await response.body?.cancel()
      fail(response)
    }
    const created = (await response.json()) as { id?: string }
    return created.id
  }
}
