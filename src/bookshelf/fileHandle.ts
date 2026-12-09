import { isFileSystemFileHandle, isLocalFilePath, type FileHandle } from '@/fileVisitor'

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
