import type { HttpClientOptions, HttpRangeResult, IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'

/** Each range stays under Baidu's 50MB direct-download limit. */
export const RANGE_SLICE_BYTES = 48 * 1024 * 1024

const storedByteLength = (value: number | undefined) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0

const abortError = () => {
  const error = new Error('The operation was aborted.')
  error.name = 'AbortError'
  return error
}

/** Baidu answers a rejected download with a small JSON body and HTTP 200. */
export const baiduRangeError = (data: Uint8Array) => {
  if (data.byteLength === 0 || data.byteLength > 4096) {
    return undefined
  }
  const text = new TextDecoder().decode(data).trim()
  if (!text.startsWith('{')) {
    return undefined
  }
  try {
    const body = JSON.parse(text) as { errno?: unknown; show_msg?: unknown }
    const errno = Number(body.errno)
    if (!Number.isFinite(errno) || errno === 0) {
      return undefined
    }
    const show = typeof body.show_msg === 'string' ? body.show_msg.trim() : ''
    return new Error(show ? `Baidu Netdisk error ${errno}: ${show}` : `Baidu Netdisk error ${errno}`)
  } catch {
    return undefined
  }
}

export type PulledFile = {
  mode: 'ranged' | 'full'
  size: number
}

/**
 * Prefer Range slices. A 200 response means the server ignored Range and `onFullBody` receives the whole file.
 * `existingLength` is the bytes already stored, so a later attempt continues from there.
 */
const acceptedBytes = (slice: Pick<HttpRangeResult, 'data' | 'storedBytes'>) =>
  slice.storedBytes != null && slice.storedBytes > 0 ? slice.storedBytes : slice.data.byteLength

const alreadyStored = (slice: Pick<HttpRangeResult, 'storedBytes'>) =>
  slice.storedBytes != null && slice.storedBytes > 0

export const pullRemoteFile = async (input: {
  httpClient: IHttpClient
  url: string
  headers?: Record<string, string>
  options?: FileUrlParserOptions
  /** Native path that receives each slice without the bytes crossing into JavaScript. */
  appendPath?: string
  existingLength: number
  writeAt: (offset: number, bytes: Uint8Array) => Promise<void>
  onFullBody: (bytes: Uint8Array) => Promise<void>
}): Promise<PulledFile> => {
  const progress = input.options?.fileDownloadingCallback
  const storedLength = storedByteLength(input.options?.fileSize)
  const signal = input.options?.abortController?.signal
  const throwIfAborted = () => {
    if (signal?.aborted) {
      throw abortError()
    }
  }
  const requestOptions = (reportProgress: boolean): HttpClientOptions => ({
    headers: input.headers,
    requireCORSProxy: input.options?.requireCORSProxy,
    timeout: 600000,
    abortController: input.options?.abortController,
    ...(storedLength > 0 ? { contentLength: storedLength } : {}),
    ...(input.appendPath ? { appendPath: input.appendPath } : {}),
    downloadProgressCallback:
      reportProgress && progress
        ? (contentLength, receivedLength, done) => {
            void progress(contentLength, receivedLength, done)
          }
        : undefined,
  })
  const readSlice = async (start: number, end: number, reportProgress = false) => {
    throwIfAborted()
    const slice = await input.httpClient.getRange(input.url, { start, end }, requestOptions(reportProgress))
    const failed = baiduRangeError(slice.data)
    if (failed) {
      throw failed
    }
    return slice
  }

  let offset = Math.max(0, input.existingLength)
  let knownTotal = storedLength
  if (offset > 0) {
    const probe = await readSlice(0, 1, false)
    if (!probe.partial) {
      if (!alreadyStored(probe)) {
        await input.onFullBody(probe.data)
      }
      return { mode: 'full', size: acceptedBytes(probe) }
    }
    if (!knownTotal) {
      knownTotal = storedByteLength(probe.totalSize)
    }
    if (knownTotal > 0 && offset > knownTotal) {
      offset = 0
    }
    if (knownTotal > 0 && offset === knownTotal) {
      await progress?.(knownTotal, offset, true)
      return { mode: 'ranged', size: knownTotal }
    }
  }
  const sliceEnd = (start: number) =>
    Math.min(start + RANGE_SLICE_BYTES, knownTotal || start + RANGE_SLICE_BYTES)
  const firstEnd = sliceEnd(offset)
  const first = await readSlice(offset, firstEnd, true)
  if (!first.partial) {
    if (!alreadyStored(first)) {
      await input.onFullBody(first.data)
    }
    return { mode: 'full', size: acceptedBytes(first) }
  }
  if (!knownTotal) {
    knownTotal = storedByteLength(first.totalSize)
  }
  const firstLength = acceptedBytes(first)
  if (firstLength === 0) {
    throw new Error('Incomplete download')
  }
  const firstAsked = firstEnd - offset
  if (!knownTotal && firstLength < firstAsked) {
    knownTotal = offset + firstLength
  }
  if (!alreadyStored(first)) {
    await input.writeAt(offset, first.data)
  }
  offset += firstLength
  if (knownTotal > 0) {
    await progress?.(knownTotal, offset, offset >= knownTotal)
  }
  while (!knownTotal || offset < knownTotal) {
    const end = knownTotal
      ? Math.min(offset + RANGE_SLICE_BYTES, knownTotal)
      : offset + RANGE_SLICE_BYTES
    const slice = await readSlice(offset, end, true)
    if (!slice.partial) {
      if (!alreadyStored(slice)) {
        await input.onFullBody(slice.data)
      }
      return { mode: 'full', size: acceptedBytes(slice) }
    }
    const length = acceptedBytes(slice)
    if (length === 0) {
      if (!knownTotal) {
        knownTotal = offset
        break
      }
      throw new Error('Incomplete download')
    }
    if (!knownTotal) {
      knownTotal = storedByteLength(slice.totalSize)
    }
    if (!alreadyStored(slice)) {
      await input.writeAt(offset, slice.data)
    }
    offset += length
    if (!knownTotal && length < end - (offset - length)) {
      knownTotal = offset
    }
    if (knownTotal > 0) {
      await progress?.(knownTotal, offset, offset >= knownTotal)
    }
  }
  return { mode: 'ranged', size: knownTotal }
}
