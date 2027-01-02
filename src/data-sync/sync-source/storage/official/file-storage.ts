import { resolveFilePath } from '../../drive-path'
import { blobContentType, limitStream } from '../upload-stream'
import {
  createOfficialClient,
  failOfficial,
  officialTransferTimeoutMs,
  startTimeout,
  type OfficialClient,
  type OfficialFileStorageOptions,
} from './client'
import type { IFileStorage } from '../IFileStorage'

/** OSS needs a Content-Length, which a streamed browser upload does not send. */
const collectBlob = async (body: ReadableStream<Uint8Array>, size: number) => {
  const reader = limitStream(body, size).getReader()
  const chunks: BlobPart[] = []
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    chunks.push(value as BlobPart)
  }
  return new Blob(chunks, { type: blobContentType })
}

const untilConsumed = (body: ReadableStream<Uint8Array>, done: () => void) => {
  const reader = body.getReader()
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      try {
        const step = await reader.read()
        if (step.done) {
          done()
          controller.close()
          return
        }
        controller.enqueue(step.value)
      } catch (error) {
        done()
        controller.error(error)
      }
    },
    cancel: (reason) => {
      done()
      return reader.cancel(reason)
    },
  })
}

/** Official OSS files at a caller path under `/{root}`. */
export class OfficialFileStorage implements IFileStorage {
  private readonly client: OfficialClient

  constructor(private readonly options: OfficialFileStorageOptions) {
    this.client = createOfficialClient(options)
  }

  hasFile = async (filePath: string) => this.client.stat(this.client.fullPath(resolveFilePath(filePath)))

  downloadFile = async (filePath: string) => {
    const url = await this.client.getUrl(this.client.fullPath(resolveFilePath(filePath)))
    if (!url) {
      return undefined
    }
    const timeout = startTimeout(officialTransferTimeoutMs)
    try {
      const response = await this.client.httpClient.fetch(url, { signal: timeout.signal })
      if (!response.ok || !response.body) {
        timeout.clear()
        await response.body?.cancel()
        if (response.status === 404 || response.ok) {
          return undefined
        }
        return failOfficial(response.status)
      }
      return untilConsumed(response.body, timeout.clear)
    } catch (error) {
      timeout.clear()
      throw error
    }
  }

  uploadFile = async (filePath: string, body: ReadableStream<Uint8Array>, size: number) => {
    try {
      const path = resolveFilePath(filePath)
      const { url: uploadUrl, currentFileLength } = await this.client.putUrl(this.client.fullPath(path), size)
      // The server counts the bytes when it signs the URL, even if the upload then fails.
      this.noteUsageChange(path, currentFileLength)
      const blob = await collectBlob(body, size)
      const timeout = startTimeout(officialTransferTimeoutMs)
      try {
        const response = await this.client.httpClient.fetch(uploadUrl, {
          method: 'PUT',
          headers: { 'Content-Type': blobContentType },
          body: blob,
          signal: timeout.signal,
        })
        await response.body?.cancel()
        if (!response.ok) {
          failOfficial(response.status)
        }
      } finally {
        timeout.clear()
      }
    } catch (error) {
      await body.cancel().catch(() => undefined)
      throw error
    }
  }

  deleteFile = async (filePath: string) => {
    const path = resolveFilePath(filePath)
    this.noteUsageChange(path, await this.client.deletePath(this.client.fullPath(path)))
  }

  private noteUsageChange = (path: string, currentFileLength: number | undefined) => {
    if (currentFileLength !== undefined && (path.startsWith('files/') || path.startsWith('covers/'))) {
      this.options.onUsageChange?.(currentFileLength)
    }
  }
}
