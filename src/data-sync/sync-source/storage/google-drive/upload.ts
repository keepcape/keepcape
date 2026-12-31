import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import {
  asBody,
  chunkRanges,
  readUploadChunks,
  requireStatus,
  sendWithServerRetry,
} from '../upload-stream'

const mebibyte = 1024 * 1024

/** Google Drive multipart upload accepts at most 5 MiB. */
export const googleSimpleLimit = 5 * mebibyte

/** 8 MiB is 32 times 256 KiB, which is the Drive resumable chunk alignment. */
export const googleChunkSize = 8 * mebibyte

type GoogleResumableTarget =
  | { name: string; parents: string[]; mimeType: string }
  | { id: string; mimeType: string }

/** Opens a resumable session and returns the Location URL that receives the byte ranges. */
const beginGoogleResumable = async (
  httpClient: IHttpClient,
  target: GoogleResumableTarget,
  total: number,
  match?: string,
) => {
  const metadata = 'id' in target
    ? { mimeType: target.mimeType }
    : { name: target.name, parents: target.parents, mimeType: target.mimeType }
  const url = 'id' in target
    ? `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(target.id)}?uploadType=resumable`
    : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable'
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=UTF-8',
    'X-Upload-Content-Type': target.mimeType,
    'X-Upload-Content-Length': String(total),
  }
  if (match) {
    headers['If-Match'] = match
  }
  const opened = await sendWithServerRetry(() =>
    httpClient.fetch(url, {
      method: 'id' in target ? 'PATCH' : 'POST',
      headers,
      body: JSON.stringify(metadata),
    }),
  )
  requireStatus(opened, 'Google Drive', [200])
  const location = opened.headers.get('Location')
  await opened.body?.cancel()
  if (!location) {
    throw new Error('Google Drive resumable upload returned no location')
  }
  return location
}

/** One resumable chunk. The request keeps the bearer token from the authorized fetch. */
const putGoogleRange = async (
  httpClient: IHttpClient,
  location: string,
  bytes: Uint8Array,
  offset: number,
  total: number,
) => {
  const end = offset + bytes.byteLength
  const response = await sendWithServerRetry(() =>
    httpClient.fetch(location, {
      method: 'PUT',
      headers: { 'Content-Range': `bytes ${offset}-${end - 1}/${total}` },
      body: asBody(bytes),
    }),
  )
  const finished = end === total
  requireStatus(response, 'Google Drive', finished ? [200, 201] : [200, 201, 308])
  await response.body?.cancel()
}

/** Resumable Drive upload. The file appears only after the last chunk is accepted. */
export const uploadGoogleResumable = async (
  httpClient: IHttpClient,
  target: GoogleResumableTarget,
  bytes: Uint8Array,
  chunkSize = googleChunkSize,
) => {
  const total = bytes.byteLength
  const location = await beginGoogleResumable(httpClient, target, total)
  for (const range of chunkRanges(total, chunkSize)) {
    await putGoogleRange(httpClient, location, bytes.subarray(range.start, range.end), range.start, total)
  }
}

/** Resumable Drive upload fed from a stream. Each request carries one chunk. */
export const uploadGoogleResumableStream = async (
  httpClient: IHttpClient,
  target: GoogleResumableTarget,
  body: ReadableStream<Uint8Array>,
  size: number,
  chunkSize = googleChunkSize,
  match?: string,
) => {
  const location = await beginGoogleResumable(httpClient, target, size, match)
  let offset = 0
  for await (const chunk of readUploadChunks(body, size, chunkSize)) {
    await putGoogleRange(httpClient, location, chunk, offset, size)
    offset += chunk.byteLength
  }
}
