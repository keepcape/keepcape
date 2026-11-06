import type { FileHandle } from '@/fileVisitor'
import { getHostContext, hasHostContext } from '@/hostContext'
import { getHandleFileName, isFileSystemFileHandle } from './fileHandle'

export const toMemoryFile = async (
  handle: FileHandle,
  fileName?: string,
): Promise<File | undefined> => {
  if (typeof File !== 'undefined' && handle instanceof File) {
    return handle.size ? handle : undefined
  }
  if (isFileSystemFileHandle(handle)) {
    const file = await handle.getFile()
    return file.size ? file : undefined
  }
  if (!hasHostContext()) {
    return undefined
  }
  const blob = await getHostContext().fileVisitor.readFile(handle)
  if (!blob?.size) {
    return undefined
  }
  const name =
    fileName ||
    (await getHostContext().fileVisitor.getFileName(handle).catch(() => '')) ||
    getHandleFileName(handle) ||
    'book'
  return new File([blob], name)
}
