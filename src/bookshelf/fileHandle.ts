import { checkIsFileUrl, isWindowsDrivePath } from '@foxycape/core/kernal/common/url'
import type { FileHandle } from '@/fileVisitor'

export const isFileSystemFileHandle = (value: unknown): value is FileSystemFileHandle =>
  typeof FileSystemFileHandle !== 'undefined' && value instanceof FileSystemFileHandle

export const getHandleFileName = (handle: FileHandle | File) => {
  if (typeof handle === 'string') {
    const path = toOsFilePath(handle)
    const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
    return slash >= 0 ? path.slice(slash + 1) : path
  }
  return handle.name
}

export const isContentUri = (handle: unknown): handle is string =>
  typeof handle === 'string' && handle.startsWith('content://')

export const isNativeFileUri = (handle: unknown): handle is string =>
  typeof handle === 'string' && (isContentUri(handle) || checkIsFileUrl(handle))

/** Desktop disk path or native URI. Does not treat web paths like `/static/sample.epub` as files. */
export const isLocalFilePath = (handle: unknown): handle is string =>
  typeof handle === 'string' && (isNativeFileUri(handle) || isWindowsDrivePath(handle))

/** A local file opened outside the shelf can be copied in. */
export const isShelfAddableSource = (value: unknown): value is FileHandle => {
  if (typeof File !== 'undefined' && value instanceof File) {
    return true
  }
  if (isFileSystemFileHandle(value)) {
    return true
  }
  return isLocalFilePath(value)
}

/** Turn `file:` URLs (including malformed `file:/H:/...`) into an OS path for `fs`. */
export const toOsFilePath = (value: string) => {
  if (!checkIsFileUrl(value)) {
    return value
  }
  const stripped = value.replace(/^file:/i, '').replace(/^[/\\]+/, '')
  let decoded = stripped
  try {
    decoded = decodeURIComponent(stripped)
  } catch {
    // keep the stripped path when percent-encoding is malformed
  }
  if (isWindowsDrivePath(decoded) || /^[a-zA-Z]:/.test(decoded)) {
    return decoded.replace(/\//g, '\\')
  }
  return `/${decoded.replace(/\\/g, '/')}`
}

type FilePermissionMode = 'read' | 'readwrite'

type PermissibleFileHandle = FileSystemFileHandle & {
  queryPermission?: (descriptor?: { mode?: FilePermissionMode }) => Promise<PermissionState>
  requestPermission?: (descriptor?: { mode?: FilePermissionMode }) => Promise<PermissionState>
}

const isPermissionError = (error: unknown) => {
  if (!error || typeof error !== 'object') {
    return false
  }
  const name = (error as { name?: string }).name
  return name === 'SecurityError' || name === 'NotAllowedError'
}

/** `requestPermission` throws SecurityError unless this call is inside a user gesture. */
const canRequestFilePermission = () => {
  if (typeof navigator === 'undefined') {
    return true
  }
  const activation = navigator.userActivation
  if (!activation) {
    return true
  }
  return activation.isActive
}

export type EnsureFilePermissionOptions = {
  /** When false, only query. A cold start must not call `requestPermission`. */
  request?: boolean
}

export const ensureFilePermission = async (
  handle: FileSystemFileHandle,
  options?: EnsureFilePermissionOptions,
) => {
  const file = handle as PermissibleFileHandle
  const descriptor = { mode: 'read' as const }
  let denied = false
  try {
    if (typeof file.queryPermission === 'function') {
      const current = await file.queryPermission(descriptor)
      if (current === 'granted') {
        return true
      }
      denied = true
    }
  } catch (error) {
    if (isPermissionError(error)) {
      return false
    }
    throw error
  }
  if (options?.request === false) {
    return !denied
  }
  if (typeof file.requestPermission !== 'function') {
    return true
  }
  if (!canRequestFilePermission()) {
    return false
  }
  try {
    return (await file.requestPermission(descriptor)) === 'granted'
  } catch {
    return false
  }
}
