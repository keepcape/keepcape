import type { IFileVisitor } from '@/fileVisitor/IFileVisitor'

export const cacheDirectorySize = async (fileVisitor: IFileVisitor, path: string): Promise<number> => {
  if (!path) {
    return 0
  }
  try {
    return await fileVisitor.getDirectorySize(path)
  } catch {
    return 0
  }
}

export const deleteCacheDirectory = async (fileVisitor: IFileVisitor, path: string): Promise<void> => {
  if (!path) {
    return
  }
  try {
    await fileVisitor.deleteDirectory(path)
  } catch {
    // Missing or already-empty directories are fine.
  }
}
