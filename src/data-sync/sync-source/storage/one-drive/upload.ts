import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import {
  asBody,
  chunkRanges,
  readUploadChunks,
  requireStatus,
  sendWithServerRetry,
} from '../upload-stream'

const mebibyte = 1024 * 1024

/** OneDrive simple PUT accepts at most 4 MiB. Larger files use an upload session. */
export const oneDriveSimpleLimit = 4 * mebibyte

/** 10 MiB is 32 times 320 KiB, which is the Graph fragment alignment. */
export const oneDriveChunkSize = 10 * mebibyte

/** Opens a OneDrive upload session. Returns the pre-authenticated upload URL. */
const beginOneDriveSession = async (
  httpClient: IHttpClient,
  createUrl: string,
  conflictBehavior: 'fail' | 'replace' = 'replace',
) => {
  const opened = await sendWithServerRetry(() =>
    httpClient.fetch(createUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ item: { '@microsoft.graph.conflictBehavior': conflictBehavior } }),
    }),
  )
  requireStatus(opened, 'OneDrive', [200])
  const created = (await opened.json()) as { uploadUrl?: string }
  if (!created.uploadUrl) {
    throw new Error('OneDrive upload session returned no url')
  }
  return created.uploadUrl
}

/** One chunk PUT. The upload URL is pre-authenticated, so this request sends no bearer token. */
const putOneDriveRange = async (
  httpClient: IHttpClient,
  uploadUrl: string,
  bytes: Uint8Array,
  offset: number,
  total: number,
) => {
  const end = offset + bytes.byteLength
  const response = await sendWithServerRetry(() =>
    httpClient.fetch(uploadUrl, {
      method: 'PUT',
      headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${total}` },
      body: asBody(bytes),
    }),
  )
  const finished = end === total
  requireStatus(response, 'OneDrive', finished ? [200, 201] : [200, 201, 202])
  await response.body?.cancel()
}

/**
 * OneDrive session upload. Chunk PUTs go to the pre-authenticated upload URL and do not send a bearer token.
 */
export const uploadOneDriveSession = async (
  httpClient: IHttpClient,
  createUrl: string,
  bytes: Uint8Array,
  chunkSize = oneDriveChunkSize,
) => {
  const uploadUrl = await beginOneDriveSession(httpClient, createUrl)
  const total = bytes.byteLength
  for (const range of chunkRanges(total, chunkSize)) {
    await putOneDriveRange(httpClient, uploadUrl, bytes.subarray(range.start, range.end), range.start, total)
  }
}

/** OneDrive session upload fed from a stream. Each request carries one chunk. */
export const uploadOneDriveSessionStream = async (
  httpClient: IHttpClient,
  createUrl: string,
  body: ReadableStream<Uint8Array>,
  size: number,
  chunkSize = oneDriveChunkSize,
  conflictBehavior: 'fail' | 'replace' = 'replace',
) => {
  const uploadUrl = await beginOneDriveSession(httpClient, createUrl, conflictBehavior)
  let offset = 0
  for await (const chunk of readUploadChunks(body, size, chunkSize)) {
    await putOneDriveRange(httpClient, uploadUrl, chunk, offset, size)
    offset += chunk.byteLength
  }
}
