import { getExtension } from '@foxycape/core/kernal/common/path'
import type { DirectoryHandle } from '@/fileVisitor'
import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'

export const IMPORT_PANEL_SELECTOR = '[data-id="bookshelf-import-panel"]'

export type DroppedBooks = {
  files: File[]
  directories: DirectoryHandle[]
}

const isSupportedBookFile = (fileName: string) => {
  const extension = getExtension(fileName, true) || ''
  if (!extension) {
    return false
  }
  return formatCatalogExtensions().some((item) => item === extension)
}

const fileKey = (file: File) => `${file.name}:${file.size}:${file.lastModified}`

const readHandle = (item: DataTransferItem) => {
  const withHandle = item as DataTransferItem & {
    getAsFileSystemHandle?: () => Promise<FileSystemHandle | null>
  }
  return withHandle.getAsFileSystemHandle?.() ?? Promise.resolve(null)
}

export const readDroppedBooks = async (dataTransfer: DataTransfer | null): Promise<DroppedBooks> => {
  const files: File[] = []
  const directories: DirectoryHandle[] = []
  const seen = new Set<string>()
  const pushFile = (file: File | null) => {
    if (!file || !isSupportedBookFile(file.name)) {
      return
    }
    const key = fileKey(file)
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    files.push(file)
  }

  const items = dataTransfer ? Array.from(dataTransfer.items) : []
  if (items.length > 0) {
    for (const item of items) {
      if (item.kind !== 'file') {
        continue
      }
      const handle = await readHandle(item)
      if (handle?.kind === 'directory') {
        directories.push(handle as FileSystemDirectoryHandle)
        continue
      }
      if (handle?.kind === 'file') {
        pushFile(await (handle as FileSystemFileHandle).getFile())
        continue
      }
      pushFile(item.getAsFile())
    }
    return { files, directories }
  }

  const list = dataTransfer?.files
  if (list) {
    for (const file of Array.from(list)) {
      pushFile(file)
    }
  }
  return { files, directories }
}
