import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'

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
const trackedAborts = new Set<AbortController>()

/** Stop in-flight remote downloads before their `.part` files are deleted. */
export const abortRemoteDownloads = () => {
  for (const controller of trackedAborts) {
    controller.abort()
  }
}

export const trackRemoteDownload = (controller: AbortController) => {
  trackedAborts.add(controller)
  const remove = () => {
    trackedAborts.delete(controller)
  }
  controller.signal.addEventListener('abort', remove, { once: true })
  return remove
}

/** Track a download so clearing cache can abort it, even when the caller passed no controller. */
export const bindRemoteDownload = (options?: FileUrlParserOptions) => {
  const controller = options?.abortController ?? new AbortController()
  if (options && !options.abortController) {
    options.abortController = controller
  }
  const stop = trackRemoteDownload(controller)
  const bound = options ?? Object.assign(new FileUrlParserOptions(), { abortController: controller })
  return { options: bound, stop }
}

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
  trackedAborts.clear()
}
