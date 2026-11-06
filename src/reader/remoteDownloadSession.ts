import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'

export type RemoteCacheHit = {
  cachePath: string
  data?: Blob
}

type DownloadProgress = NonNullable<FileUrlParserOptions['fileDownloadingCallback']>

type DownloadSession = {
  listeners: Set<DownloadProgress>
  promise: Promise<RemoteCacheHit>
}

const sessions = new Map<string, DownloadSession>()

const isAbortError = (error: unknown) =>
  Boolean(error && typeof error === 'object' && 'name' in error && error.name === 'AbortError')

/**
 * One download per cache path.
 * A later open waits on the same attempt and receives its progress.
 * An aborted attempt is not reused by a caller that is still opening.
 */
export const joinRemoteDownload = async (
  cachePath: string,
  options: FileUrlParserOptions | undefined,
  start: (progress: DownloadProgress) => Promise<RemoteCacheHit>,
): Promise<RemoteCacheHit> => {
  const existing = sessions.get(cachePath)
  if (existing) {
    if (options?.fileDownloadingCallback) {
      existing.listeners.add(options.fileDownloadingCallback)
    }
    try {
      return await existing.promise
    } catch (error) {
      if (options?.abortController?.signal.aborted || !isAbortError(error)) {
        throw error
      }
      return joinRemoteDownload(cachePath, options, start)
    }
  }

  const listeners = new Set<DownloadProgress>()
  if (options?.fileDownloadingCallback) {
    listeners.add(options.fileDownloadingCallback)
  }
  const session: DownloadSession = {
    listeners,
    promise: Promise.resolve({ cachePath }),
  }
  const progress: DownloadProgress = async (contentLength, receivedLength, done) => {
    for (const listener of session.listeners) {
      await listener(contentLength, receivedLength, done)
    }
  }
  const promise = start(progress).finally(() => {
    if (sessions.get(cachePath) === session) {
      sessions.delete(cachePath)
    }
  })
  session.promise = promise
  sessions.set(cachePath, session)
  return promise
}

/** Drop in-flight entries. Tests use this so cases do not share a download. */
export const resetRemoteDownloadSessions = () => {
  sessions.clear()
}
