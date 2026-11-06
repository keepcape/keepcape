import type { IByteSource } from '@foxycape/core/kernal/io/IByteSource'

const MB = 1024 * 1024
/** Files at or below this size are hashed in full. */
const FULL_MD5_LIMIT = 3 * MB
const SAMPLE_BYTES = 1 * MB

/**
 * simpleId of a byte source.
 * Small files are a full MD5. Larger files use the first, middle, and last 1MB plus the byte length.
 */
export const simpleIdFromByteSource = async (
  source: IByteSource,
  computeMd5: (blob: Blob) => Promise<string>,
) => {
  const parts: BlobPart[] = []
  if (source.size <= FULL_MD5_LIMIT) {
    await collectRange(source, parts, 0, source.size)
  } else {
    const middleStart = Math.floor((source.size - SAMPLE_BYTES) / 2)
    await collectRange(source, parts, 0, SAMPLE_BYTES)
    await collectRange(source, parts, middleStart, middleStart + SAMPLE_BYTES)
    await collectRange(source, parts, source.size - SAMPLE_BYTES, source.size)
    parts.push(new TextEncoder().encode(String(source.size)))
  }
  const simpleId = (await computeMd5(new Blob(parts))).trim()
  if (!simpleId) {
    throw new Error('Unable to read file bytes')
  }
  return simpleId
}

const collectRange = async (
  source: IByteSource,
  parts: BlobPart[],
  start: number,
  end: number,
) => {
  let offset = start
  while (offset < end) {
    const next = Math.min(offset + SAMPLE_BYTES, end)
    const chunk = await source.read(offset, next)
    if (chunk.byteLength === 0) {
      throw new Error(`Failed to read file bytes at offset ${offset}`)
    }
    const copy = new ArrayBuffer(chunk.byteLength)
    new Uint8Array(copy).set(chunk)
    parts.push(copy)
    offset += chunk.byteLength
  }
}
