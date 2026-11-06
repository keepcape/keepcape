import type { DirectoryHandle, FileHandle } from '@/fileVisitor'

export type ImportFolderTreeDeps = {
  checkContainFiles: (directory: DirectoryHandle, extensions: string[]) => Promise<boolean>
  getDirectoryName: (directory: DirectoryHandle) => Promise<string>
  getFiles: (directory: DirectoryHandle, extensions: string[]) => Promise<FileHandle[]>
  getDirectories: (directory: DirectoryHandle) => Promise<DirectoryHandle[]>
  ensureFolder: (name: string, parentId: string | null) => Promise<string | undefined>
  importFile: (handle: FileHandle, folderId: string) => Promise<void>
  isCancelled?: () => boolean
}

export const walkImportFolderTree = async (
  directory: DirectoryHandle,
  parentFolderId: string | null,
  extensions: string[],
  deps: ImportFolderTreeDeps,
): Promise<void> => {
  if (deps.isCancelled?.()) {
    return
  }
  const hasFiles = await deps.checkContainFiles(directory, extensions)
  if (!hasFiles) {
    return
  }
  const name = (await deps.getDirectoryName(directory)).trim()
  if (!name) {
    return
  }
  const folderId = await deps.ensureFolder(name, parentFolderId)
  if (!folderId) {
    return
  }
  const files = await deps.getFiles(directory, extensions)
  for (const handle of files) {
    if (deps.isCancelled?.()) {
      return
    }
    await deps.importFile(handle, folderId)
  }
  const children = await deps.getDirectories(directory)
  for (const child of children) {
    if (deps.isCancelled?.()) {
      return
    }
    await walkImportFolderTree(child, folderId, extensions, deps)
  }
}
