import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { resolveFilePath, resolveRoot } from '../../drive-path'
import type { IFileStorage } from '../IFileStorage'

export type WebdavFileStorageOptions = {
  httpClient: IHttpClient
  baseUrl: string
  root?: string
}

const encodePath = (segments: string[]) => segments.map((segment) => encodeURIComponent(segment)).join('/')

const joinUrl = (baseUrl: string, segments: string[]) => {
  const root = baseUrl.replace(/\/+$/, '')
  const suffix = encodePath(segments)
  return suffix ? `${root}/${suffix}` : root
}

const mkcolOk = (status: number) => status === 201 || status === 405 || status === 301 || status === 200

/** WebDAV bytes. Auth headers stay on the caller client. Browser calls may need a proxy when the server has no CORS. */
export class WebdavFileStorage implements IFileStorage {
  private readonly httpClient: IHttpClient
  private readonly baseUrl: string
  private readonly root: string[]

  constructor(options: WebdavFileStorageOptions) {
    this.httpClient = options.httpClient
    this.baseUrl = options.baseUrl
    this.root = resolveRoot(options.root)
  }

  hasFile = async (path: string) => {
    const response = await this.httpClient.fetch(this.fileUrl(path), { method: 'HEAD' })
    await response.body?.cancel()
    return response.ok
  }

  downloadFile = async (path: string) => {
    const response = await this.httpClient.fetch(this.fileUrl(path), { method: 'GET' })
    if (response.status === 404) {
      await response.body?.cancel()
      return undefined
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel()
      throw new Error(`WebDAV download failed: ${response.status}`)
    }
    return response.body
  }

  uploadFile = async (path: string, body: ReadableStream<Uint8Array>, size: number) => {
    try {
      await this.ensureParents(path)
      const response = await this.httpClient.fetch(this.fileUrl(path), {
        method: 'PUT',
        headers: { 'Content-Length': String(size) },
        body,
        duplex: 'half',
      } as RequestInit)
      await response.body?.cancel()
      if (!response.ok) {
        throw new Error(`WebDAV upload failed: ${response.status}`)
      }
    } catch (error) {
      await body.cancel().catch(() => undefined)
      throw error
    }
  }

  deleteFile = async (path: string) => {
    const response = await this.httpClient.fetch(this.fileUrl(path), { method: 'DELETE' })
    await response.body?.cancel()
    if (!response.ok && response.status !== 404) {
      throw new Error(`WebDAV delete failed: ${response.status}`)
    }
  }

  private fileUrl = (path: string) => joinUrl(this.baseUrl, [...this.root, ...resolveFilePath(path).split('/')])

  private ensureParents = async (path: string) => {
    const segments = [...this.root, ...resolveFilePath(path).split('/').slice(0, -1)]
    for (let index = 1; index <= segments.length; index += 1) {
      const response = await this.httpClient.fetch(joinUrl(this.baseUrl, segments.slice(0, index)), { method: 'MKCOL' })
      await response.body?.cancel()
      if (!mkcolOk(response.status) && response.status !== 404) {
        throw new Error(`WebDAV folder create failed: ${response.status}`)
      }
    }
  }
}
