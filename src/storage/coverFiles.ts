import { digestStream } from '@/crypto/hash'
import type { IFileVisitor } from '@/fileVisitor/IFileVisitor'
import { COVERS_ROOT_DIR, coverFileName, isCoverPath } from '@/lib/cachePath'

export const coverPathForHash = (sha1: string) => `${COVERS_ROOT_DIR}/${sha1}`

export const isCoverDataUrl = (value: string | undefined): value is string =>
  Boolean(value?.startsWith('data:'))

const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = ''
  const chunkSize = 0x8000
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize))
  }
  return btoa(binary)
}

const base64ToBytes = (value: string) => {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index)
  }
  return bytes
}

const mimeFromBytes = (bytes: Uint8Array) => {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg'
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return 'image/png'
  }
  if (bytes.length >= 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return 'image/gif'
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp'
  }
  return undefined
}

export const isCoverImageBytes = (bytes: Uint8Array) => Boolean(mimeFromBytes(bytes))

export const bytesToCoverDataUrl = (bytes: Uint8Array) => {
  const mime = mimeFromBytes(bytes)
  if (!mime) {
    return undefined
  }
  return `data:${mime};base64,${bytesToBase64(bytes)}`
}

export const coverDataUrlToBytes = (dataUrl: string) => {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) {
    throw new Error('Invalid cover data URL')
  }
  const header = dataUrl.slice(0, comma)
  const payload = dataUrl.slice(comma + 1)
  if (/;base64/i.test(header)) {
    return base64ToBytes(payload)
  }
  return new TextEncoder().encode(decodeURIComponent(payload))
}

const blobBytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer())

const storedCoverIsImage = async (visitor: IFileVisitor, path: string) => {
  try {
    return isCoverImageBytes(await blobBytes(await visitor.readFile(path)))
  } catch {
    return false
  }
}

export const persistCoverBytes = async (visitor: IFileVisitor, bytes: Uint8Array) => {
  const sha1 = await digestStream(bytes, 'SHA-1')
  const path = coverPathForHash(sha1)
  if (!(await visitor.exists(path)) || !(await storedCoverIsImage(visitor, path))) {
    const saved = await visitor.saveFile(new Blob([bytes.slice()]), path, { opfs: true, root: 'covers' })
    if (!saved) {
      throw new Error('Unable to save cover file')
    }
  }
  return path
}

export const persistCoverValue = async (visitor: IFileVisitor, value: string | undefined) => {
  const trimmed = value?.trim()
  if (!trimmed) {
    return undefined
  }
  if (isCoverPath(trimmed)) {
    return trimmed
  }
  if (!isCoverDataUrl(trimmed)) {
    return trimmed
  }
  return persistCoverBytes(visitor, coverDataUrlToBytes(trimmed))
}

/** SHA-1 of a stored cover value. A cover file is named by its hash, so its bytes stay unread. */
export const readCoverHash = async (value: string | undefined, visitor?: IFileVisitor) => {
  const trimmed = value?.trim()
  if (!trimmed) {
    return undefined
  }
  try {
    if (isCoverDataUrl(trimmed)) {
      const bytes = coverDataUrlToBytes(trimmed)
      return bytes.byteLength > 0 ? await digestStream(bytes, 'SHA-1') : undefined
    }
    if (visitor && isCoverPath(trimmed) && (await visitor.exists(trimmed))) {
      return coverFileName(trimmed)
    }
  } catch {
    // An unreadable cover counts as missing.
  }
  return undefined
}

export const readCoverValue = async (visitor: IFileVisitor, value: string | undefined) => {
  const trimmed = value?.trim()
  if (!trimmed) {
    return undefined
  }
  if (isCoverDataUrl(trimmed) || !isCoverPath(trimmed)) {
    return trimmed
  }
  try {
    const packed = await blobBytes(await visitor.readFile(trimmed))
    if (packed.byteLength === 0) {
      return undefined
    }
    return bytesToCoverDataUrl(packed)
  } catch {
    return undefined
  }
}
