import { getExtension } from '@foxycape/core/kernal/common/path'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import {
  getHandleFileName,
  isFileSystemFileHandle,
  pickFilesWithInput,
  type DirectoryHandle,
  type FileHandle,
  type IFileVisitor,
} from '@/fileVisitor'
import { formatCatalogAccept, formatCatalogExtensions } from '@/mediaTypes/formatCatalog'

export type ChooseBookFilesPorts = {
  fileVisitor: Pick<IFileVisitor, 'chooseFiles' | 'chooseDirectories' | 'saveFile' | 'readFile' | 'getFileName'>
  supportChooseDirectories?: () => boolean
}

const persistFile = async (file: File, ports?: ChooseBookFilesPorts): Promise<FileHandle | undefined> => {
  if (!ports) {
    return undefined
  }
  try {
    const extension = getExtension(file.name) || ''
    const path = await ports.fileVisitor.saveFile(file, `${getUuid(true)}/${file.name || `book${extension}`}`, {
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
  ports?: ChooseBookFilesPorts,
): Promise<FileHandle[]> => {
  if (ports) {
    try {
      return await ports.fileVisitor.chooseFiles(formatCatalogExtensions(), multiple)
    } catch {
      return []
    }
  }
  const files = await pickFilesWithInput({
    accept: formatCatalogAccept(),
    multiple,
  })
  if (!options?.opfs) {
    return files
  }
  const handles: FileHandle[] = []
  for (const file of files) {
    const path = await persistFile(file, ports)
    if (path) {
      handles.push(path)
    }
  }
  return handles
}

export const chooseBookDirectories = async (ports?: ChooseBookFilesPorts): Promise<DirectoryHandle[]> => {
  if (!ports || ports.supportChooseDirectories?.() !== true) {
    return []
  }
  try {
    return await ports.fileVisitor.chooseDirectories(true)
  } catch {
    return []
  }
}

export const readBookFile = async (handle: FileHandle, ports?: ChooseBookFilesPorts) => {
  if (handle instanceof File) {
    return handle
  }
  if (isFileSystemFileHandle(handle)) {
    return handle.getFile()
  }
  if (ports) {
    return ports.fileVisitor.readFile(handle)
  }
  return new Blob()
}

export const getBookFileName = async (handle: FileHandle, ports?: ChooseBookFilesPorts) => {
  if (handle instanceof File) {
    return handle.name
  }
  if (ports) {
    return ports.fileVisitor.getFileName(handle)
  }
  return getHandleFileName(handle)
}
