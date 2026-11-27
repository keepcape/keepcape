import { getExtension } from '@foxycape/core/kernal/common/path'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import { pickFilesWithInput, type DirectoryHandle, type FileHandle } from '@/fileVisitor'
import { getHostContext, hasHostContext } from '@/hostContext'
import { resourceAccept, resourceExtensions } from './bookExtensions'
import { getHandleFileName, isFileSystemFileHandle } from './fileHandle'

const persistFile = async (file: File): Promise<FileHandle | undefined> => {
  if (!hasHostContext()) {
    return undefined
  }
  try {
    const extension = getExtension(file.name) || ''
    const path = await getHostContext().fileVisitor.saveFile(file, `${getUuid(true)}/${file.name || `book${extension}`}`, {
      opfs: true,
      root: 'library',
    })
    return path || undefined
  } catch {
    return undefined
  }
}

export const chooseBookFiles = async (
  multiple: boolean,
  options?: { opfs?: boolean },
): Promise<FileHandle[]> => {
  if (hasHostContext()) {
    try {
      return await getHostContext().fileVisitor.chooseFiles(resourceExtensions(), multiple)
    } catch {
      return []
    }
  }
  const files = await pickFilesWithInput({
    accept: resourceAccept(),
    multiple,
  })
  if (!options?.opfs) {
    return files
  }
  const handles: FileHandle[] = []
  for (const file of files) {
    const path = await persistFile(file)
    if (path) {
      handles.push(path)
    }
  }
  return handles
}

export const chooseBookDirectories = async (): Promise<DirectoryHandle[]> => {
  if (!hasHostContext() || getHostContext().supportChooseDirectories?.() !== true) {
    return []
  }
  try {
    return await getHostContext().fileVisitor.chooseDirectories(true)
  } catch {
    return []
  }
}

export const readBookFile = async (handle: FileHandle) => {
  if (handle instanceof File) {
    return handle
  }
  if (isFileSystemFileHandle(handle)) {
    return handle.getFile()
  }
  if (hasHostContext()) {
    return getHostContext().fileVisitor.readFile(handle)
  }
  return new Blob()
}

export const getBookFileName = async (handle: FileHandle) => {
  if (handle instanceof File) {
    return handle.name
  }
  if (hasHostContext()) {
    return getHostContext().fileVisitor.getFileName(handle)
  }
  return getHandleFileName(handle)
}

export const getBookExtension = (fileName: string) => getExtension(fileName, true) || ''
