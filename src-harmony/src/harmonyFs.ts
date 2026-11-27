import { convertArrayBufferToBase64, convertBase64ToArrayBuffer } from '@foxycape/core/kernal/common/buffer'
import { callHarmony } from './HarmonyBridge'

/** One bridge payload stays small enough to cross as base64. */
export const HARMONY_FS_CHUNK_BYTES = 2 * 1024 * 1024

export type HarmonyFsStat = {
  exists: boolean
  size: number
  directory: boolean
}

const asStat = (result: unknown): HarmonyFsStat => {
  if (!result || typeof result !== 'object') {
    return { exists: false, size: 0, directory: false }
  }
  const record = result as HarmonyFsStat
  const size = typeof record.size === 'number' && record.size >= 0 ? record.size : 0
  return {
    exists: record.exists === true,
    size,
    directory: record.directory === true,
  }
}

const encodeChunk = async (bytes: Uint8Array) => {
  const encoded = await convertArrayBufferToBase64(bytes, false)
  if (!encoded) {
    throw new Error('Unable to access the file')
  }
  return encoded
}

export const harmonyCacheDirectory = async () => {
  const result = await callHarmony<unknown>('getCacheDirectory')
  return typeof result === 'string' ? result : ''
}

export const harmonyLibraryDirectory = async () => {
  const result = await callHarmony<unknown>('getLibraryDirectory')
  return typeof result === 'string' ? result : ''
}

export const statHarmonyPath = async (path: string) => asStat(await callHarmony('fsStat', { path }))

export const readHarmonyChunk = async (path: string, offset: number, length: number) => {
  if (!path || length <= 0 || offset < 0) {
    return new Uint8Array(0)
  }
  const parts: Uint8Array[] = []
  let read = 0
  while (read < length) {
    const ask = Math.min(HARMONY_FS_CHUNK_BYTES, length - read)
    const result = await callHarmony<{ data?: string }>('fsRead', {
      path,
      offset: offset + read,
      length: ask,
    })
    const encoded = typeof result?.data === 'string' ? result.data : ''
    if (!encoded) {
      break
    }
    const bytes = new Uint8Array(convertBase64ToArrayBuffer(encoded))
    if (bytes.byteLength === 0) {
      break
    }
    parts.push(bytes)
    read += bytes.byteLength
    if (bytes.byteLength < ask) {
      break
    }
  }
  if (parts.length === 0) {
    return new Uint8Array(0)
  }
  if (parts.length === 1) {
    return parts[0]
  }
  const merged = new Uint8Array(read)
  let position = 0
  for (const part of parts) {
    merged.set(part, position)
    position += part.byteLength
  }
  return merged
}

export const writeHarmonyBytes = async (path: string, offset: number, bytes: Uint8Array, truncate: boolean) => {
  if (!path || offset < 0) {
    throw new Error('Unable to access the file')
  }
  if (bytes.byteLength === 0) {
    await callHarmony('fsWrite', { path, offset, data: '', truncate })
    return
  }
  let index = 0
  let first = truncate
  while (index < bytes.byteLength) {
    const end = Math.min(index + HARMONY_FS_CHUNK_BYTES, bytes.byteLength)
    const data = await encodeChunk(bytes.subarray(index, end))
    await callHarmony('fsWrite', {
      path,
      offset: offset + index,
      data,
      truncate: first,
    })
    first = false
    index = end
  }
}

export const mkdirHarmony = async (path: string) => {
  const result = await callHarmony<unknown>('fsMkdir', { path })
  return typeof result === 'string' && result ? result : path
}

export const removeHarmonyFile = async (path: string) => {
  await callHarmony('fsRemove', { path })
}

export const removeHarmonyDirectory = async (path: string) => {
  await callHarmony('fsRemoveDir', { path })
}

export const renameHarmonyPath = async (path: string, dest: string) => {
  const result = await callHarmony<unknown>('fsRename', { path, dest })
  return result === true
}

export const harmonyDirectorySize = async (path: string) => {
  const result = await callHarmony<unknown>('fsDirectorySize', { path })
  return typeof result === 'number' && result > 0 ? result : 0
}
