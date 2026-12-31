import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import {
  asBody,
  chunkRanges,
  readUploadChunks,
  requireStatus,
  sendWithServerRetry,
} from '../upload-stream'

const mebibyte = 1024 * 1024

/** Dropbox files/upload accepts at most 150 MiB. */
export const dropboxSimpleLimit = 150 * mebibyte

const dropboxChunkSize = 8 * mebibyte

export const needsDropboxSession = (byteLength: number) => byteLength > dropboxSimpleLimit

export const headerJson = (value: unknown) =>
  JSON.stringify(value).replace(/[\u007f-\uffff]/g, (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)

const postDropbox = async (httpClient: IHttpClient, url: string, arg: unknown, body: Uint8Array) => {
  const response = await sendWithServerRetry(() =>
    httpClient.fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/octet-stream',
        'Dropbox-API-Arg': headerJson(arg),
      },
      body: asBody(body),
    }),
  )
  requireStatus(response, 'Dropbox', [200])
  return response
}

/** Starts a session with the first bytes and returns the session id. */
const startDropboxSession = async (httpClient: IHttpClient, bytes: Uint8Array) => {
  const started = await postDropbox(
    httpClient,
    'https://content.dropboxapi.com/2/files/upload_session/start',
    { close: false },
    bytes,
  )
  const startedBody = (await started.json()) as { session_id?: string }
  if (!startedBody.session_id) {
    throw new Error('Dropbox upload session returned no id')
  }
  return startedBody.session_id
}

/** Appends a middle part. The cursor offset is the number of bytes already accepted. */
const appendDropboxSession = async (
  httpClient: IHttpClient,
  sessionId: string,
  offset: number,
  bytes: Uint8Array,
) => {
  const response = await postDropbox(
    httpClient,
    'https://content.dropboxapi.com/2/files/upload_session/append_v2',
    { cursor: { session_id: sessionId, offset }, close: false },
    bytes,
  )
  await response.body?.cancel()
}

/** Commits the session. The last part's bytes are this request's body. */
const finishDropboxSession = async (
  httpClient: IHttpClient,
  sessionId: string,
  offset: number,
  path: string,
  bytes: Uint8Array,
  mode: { '.tag': 'overwrite' } | { '.tag': 'add' } | { '.tag': 'update'; update: string } = { '.tag': 'overwrite' },
) => {
  const finished = await postDropbox(
    httpClient,
    'https://content.dropboxapi.com/2/files/upload_session/finish',
    {
      cursor: { session_id: sessionId, offset },
      commit: { path, mode, mute: true },
    },
    bytes,
  )
  await finished.body?.cancel()
}

/** Dropbox upload session. Each request stays on the normal content API and keeps the bearer token. */
export const uploadDropboxSession = async (
  httpClient: IHttpClient,
  path: string,
  bytes: Uint8Array,
  chunkSize = dropboxChunkSize,
) => {
  const ranges = chunkRanges(bytes.byteLength, chunkSize)
  const first = ranges[0]
  if (!first) {
    throw new Error('Dropbox upload session needs bytes')
  }
  const sessionId = await startDropboxSession(httpClient, bytes.subarray(first.start, first.end))
  let offset = first.end
  for (const range of ranges.slice(1, -1)) {
    await appendDropboxSession(httpClient, sessionId, offset, bytes.subarray(range.start, range.end))
    offset = range.end
  }
  const last = ranges.length === 1 ? { start: offset, end: offset } : ranges[ranges.length - 1]
  if (!last) {
    throw new Error('Dropbox upload session needs bytes')
  }
  await finishDropboxSession(httpClient, sessionId, offset, path, bytes.subarray(last.start, last.end))
}

/** Dropbox upload session fed from a stream. Each request carries one chunk. */
export const uploadDropboxSessionStream = async (
  httpClient: IHttpClient,
  path: string,
  body: ReadableStream<Uint8Array>,
  size: number,
  chunkSize = dropboxChunkSize,
  mode: { '.tag': 'overwrite' } | { '.tag': 'add' } | { '.tag': 'update'; update: string } = { '.tag': 'overwrite' },
) => {
  let offset = 0
  let sessionId = ''
  for await (const chunk of readUploadChunks(body, size, chunkSize)) {
    const end = offset + chunk.byteLength
    const last = end === size
    if (!sessionId) {
      sessionId = await startDropboxSession(httpClient, chunk)
      if (last) {
        await finishDropboxSession(httpClient, sessionId, end, path, new Uint8Array(), mode)
      }
    } else if (last) {
      await finishDropboxSession(httpClient, sessionId, offset, path, chunk, mode)
    } else {
      await appendDropboxSession(httpClient, sessionId, offset, chunk)
    }
    offset = end
  }
}
