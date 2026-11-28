import { getUuid } from '@foxycape/core/kernal/common/uuid'
import type { IOPFSWorker } from './IOPFSWorker'

type PendingCallback = {
  resolve: (value: Record<string, unknown>) => void
  reject: (reason?: unknown) => void
}

/**
 * Main-thread proxy for the OPFS Web Worker.
 */
export class OPFSWorker implements IOPFSWorker {
  private readonly worker: Worker
  private callbacks = new Map<string, PendingCallback>()
  private isDisposed = false

  constructor(worker: Worker) {
    this.worker = worker
    this.bindEvents()
    this.worker.onerror = (e) => {
      console.error(this.constructor.name, 'worker onerror', e)
    }
    this.worker.onmessageerror = (e) => {
      console.error(this.constructor.name, 'worker onmessageerror', e)
    }
  }

  async dispose(): Promise<void> {
    if (this.isDisposed) {
      return
    }
    this.isDisposed = true
    this.callbacks.clear()
    this.unbindEvents()
    this.worker.terminate()
  }

  async saveFile(filePath: string, data: ArrayBuffer, mimetype: string) {
    this.checkDisposed()
    const eventId = getUuid(true)
    return this.request(
      eventId,
      { eventId, action: 'saveFile', filePath, fileData: data, mimetype },
      [data],
      (result) => ({ filePath: String(result.filePath) }),
    )
  }

  async writeAt(filePath: string, position: number, data: ArrayBuffer) {
    this.checkDisposed()
    const eventId = getUuid(true)
    await this.request(
      eventId,
      { eventId, action: 'writeAt', filePath, position, fileData: data },
      [data],
      () => undefined,
    )
  }

  async readFile(filePath: string) {
    this.checkDisposed()
    const eventId = getUuid(true)
    const file = await this.request(
      eventId,
      { eventId, action: 'readFile', filePath },
      undefined,
      (result) => result.file,
    )
    if (file instanceof File && file.size > 0) {
      return file
    }
    return this.readUnreadableFile(filePath)
  }

  async readFileChunk(filePath: string, offset: number, length: number) {
    this.checkDisposed()
    const eventId = getUuid(true)
    return this.request(
      eventId,
      { eventId, action: 'readFileChunk', filePath, offset, length },
      undefined,
      (result) => {
        const data = result.data
        if (!(data instanceof ArrayBuffer)) {
          throw new Error('Unable to access the file')
        }
        return new Uint8Array(data)
      },
    )
  }

  /** Firefox cannot read an OPFS file cloned from the worker. Copy the bytes instead. */
  private readUnreadableFile = async (filePath: string) => {
    this.checkDisposed()
    const eventId = getUuid(true)
    return this.request(eventId, { eventId, action: 'readFileBytes', filePath }, undefined, (result) => {
      const data = result.data
      if (!(data instanceof ArrayBuffer)) {
        throw new Error('Unable to access the file')
      }
      const name =
        (typeof result.fileName === 'string' && result.fileName) || filePath.split('/').pop() || 'file'
      const type = typeof result.mimetype === 'string' ? result.mimetype : ''
      const lastModified = typeof result.lastModified === 'number' ? result.lastModified : undefined
      return new File([data], name, {
        type,
        ...(lastModified !== undefined ? { lastModified } : {}),
      })
    })
  }

  async deleteFile(filePath: string) {
    this.checkDisposed()
    const eventId = getUuid(true)
    await this.request(eventId, { eventId, action: 'deleteFile', filePath }, undefined, () => undefined)
  }

  async moveFile(fromPath: string, toPath: string) {
    this.checkDisposed()
    const eventId = getUuid(true)
    return this.request(
      eventId,
      { eventId, action: 'moveFile', fromPath, toPath },
      undefined,
      (result) => ({ filePath: String(result.filePath) }),
    )
  }

  async fileExists(filePath: string) {
    this.checkDisposed()
    const eventId = getUuid(true)
    return this.request(
      eventId,
      { eventId, action: 'fileExists', filePath },
      undefined,
      (result) => Boolean(result.exists),
    )
  }

  async getFileSize(filePath: string) {
    this.checkDisposed()
    const eventId = getUuid(true)
    return this.request(
      eventId,
      { eventId, action: 'getFileSize', filePath },
      undefined,
      (result) => Number(result.size ?? 0),
    )
  }

  async listFiles(dirPath?: string) {
    this.checkDisposed()
    const eventId = getUuid(true)
    return this.request(
      eventId,
      { eventId, action: 'listFiles', dirPath: dirPath ?? '' },
      undefined,
      (result) => (Array.isArray(result.files) ? (result.files as string[]) : []),
    )
  }

  async deleteDirectory(dirPath: string) {
    this.checkDisposed()
    const eventId = getUuid(true)
    await this.request(
      eventId,
      { eventId, action: 'deleteDirectory', dirPath },
      undefined,
      () => undefined,
    )
  }

  async getDirectorySize(dirPath?: string) {
    this.checkDisposed()
    const eventId = getUuid(true)
    return this.request(
      eventId,
      { eventId, action: 'getDirectorySize', dirPath: dirPath ?? '' },
      undefined,
      (result) => Number(result.size ?? 0),
    )
  }

  private request = <T>(
    eventId: string,
    payload: Record<string, unknown>,
    transfer: Transferable[] | undefined,
    map: (data: Record<string, unknown>) => T,
  ): Promise<T> => {
    return new Promise<T>((resolve, reject) => {
      this.callbacks.set(eventId, {
        resolve: (data) => resolve(map(data)),
        reject,
      })
      this.worker.postMessage(payload, transfer?.length ? transfer : undefined)
    })
  }

  private bindEvents = () => {
    this.worker.addEventListener('message', this.onMessage)
  }

  private unbindEvents = () => {
    this.worker.removeEventListener('message', this.onMessage)
  }

  private onMessage = (e: MessageEvent) => {
    const eventId = e.data?.eventId as string | undefined
    if (!eventId || !this.callbacks.has(eventId)) {
      return
    }
    const callback = this.callbacks.get(eventId)
    this.callbacks.delete(eventId)
    if (!callback) {
      return
    }
    if (e.data.state === 'SUCCESS') {
      callback.resolve(e.data)
    } else {
      callback.reject(e.data)
    }
  }

  private checkDisposed = () => {
    if (this.isDisposed) {
      throw new Error('OPFSWorker has been disposed')
    }
  }
}
