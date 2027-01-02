import { FilePackage } from '@foxycape/core/kernal'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IFileStorage } from '@/data-sync/sync-source/storage/IFileStorage'
import { CustomError } from '@/lib/error'
import type { IFilePackageProvider } from './IFilePackageProvider'
import { lookupBookshelfResource, type BookshelfResourceLookup } from './lookupBookshelfResource'

/**
 * Book files in the current sync storage, keyed by `simpleId`.
 * `get` only describes the file, so a cached copy opens without the network.
 */
export class SyncFilePackageProvider implements IFilePackageProvider {
  constructor(private readonly deps: SyncFilePackageProviderDeps) {}

  get = async (simpleId: string): Promise<FilePackage | undefined> => {
    const resource = await lookupBookshelfResource({ simpleId }, this.deps.lookup)
    if (!resource?.filePath?.trim()) {
      return undefined
    }
    const id = simpleId.trim()
    const extension = resource.extension?.trim() ?? ''
    const filePackage = new FilePackage()
    filePackage.id = id
    filePackage.fileUrl = `${syncFileUrlBase}${encodeURIComponent(id)}/book${extension}`
    if (extension) {
      filePackage.extension = extension
    }
    if (resource.fileName) {
      filePackage.fileName = resource.fileName
    }
    if (resource.size && resource.size > 0) {
      filePackage.fileSize = resource.size
    }
    return filePackage
  }

  download = async (simpleId: string, options?: FileUrlParserOptions): Promise<Blob> => {
    const signal = options?.abortController?.signal
    const resource = await lookupBookshelfResource({ simpleId }, this.deps.lookup)
    const filePath = resource?.filePath?.trim()
    if (!filePath) {
      throw notFound()
    }
    throwIfAborted(signal)
    const opening = this.deps.getFiles().downloadFile(filePath)
    const stream = await untilAborted(opening, signal).catch((error: unknown) => {
      void opening.then((late) => late?.cancel()).catch(() => undefined)
      throw error
    })
    if (!stream) {
      throw notFound()
    }
    const blob = await collectStream(stream, resource?.size || options?.fileSize || 0, options)
    if (blob.size === 0) {
      throw notFound()
    }
    return blob
  }
}

/** The `simpleId` inside a {@link SyncFilePackageProvider} url. */
export const readSyncFileUrl = (url: unknown) => {
  if (typeof url !== 'string' || !url.startsWith(syncFileUrlBase)) {
    return undefined
  }
  const [id] = url.slice(syncFileUrlBase.length).split('/')
  return id ? decodeURIComponent(id) : undefined
}

const collectStream = async (
  stream: ReadableStream<Uint8Array>,
  total: number,
  options?: FileUrlParserOptions,
) => {
  const signal = options?.abortController?.signal
  const progress = options?.fileDownloadingCallback
  const reader = stream.getReader()
  const cancel = () => {
    void reader.cancel().catch(() => undefined)
  }
  signal?.addEventListener('abort', cancel, { once: true })
  const chunks: BlobPart[] = []
  let received = 0
  let reportedAt = 0
  try {
    throwIfAborted(signal)
    for (;;) {
      const { done, value } = await reader.read()
      throwIfAborted(signal)
      if (done) {
        break
      }
      chunks.push(value as BlobPart)
      received += value.byteLength
      const now = Date.now()
      if (progress && now - reportedAt >= progressIntervalMs) {
        reportedAt = now
        await progress(total, received, false)
      }
    }
  } catch (error) {
    cancel()
    throw error
  } finally {
    signal?.removeEventListener('abort', cancel)
  }
  await progress?.(received, received, true)
  return new Blob(chunks)
}

const untilAborted = <T>(pending: Promise<T>, signal?: AbortSignal) => {
  if (!signal) {
    return pending
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError())
    signal.addEventListener('abort', onAbort, { once: true })
    pending.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    throw abortError()
  }
}

const abortError = () => {
  const error = new Error('The operation was aborted.')
  error.name = 'AbortError'
  return error
}

const notFound = () => new CustomError('Not found file', 'file-not-found')

/** Core only attaches an abort controller to http urls. This host is never requested. */
const syncFileUrlBase = 'https://sync-file.invalid/'
const progressIntervalMs = 100

export type SyncFilePackageProviderDeps = {
  lookup: BookshelfResourceLookup
  /** Read on every download so a switched sync source applies at once. */
  getFiles: () => IFileStorage
}
