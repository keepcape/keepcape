import type { DirectoryHandle } from './IFileVisitor'

const isDirectoryHandle = (directory: DirectoryHandle): directory is FileSystemDirectoryHandle =>
  typeof FileSystemDirectoryHandle !== 'undefined' && directory instanceof FileSystemDirectoryHandle

/**
 * Directory leaf name for web handles and native string paths.
 * Does not strip a trailing extension — folder names may contain dots.
 */
export const parseDirectoryName = (directory: DirectoryHandle): string => {
  if (isDirectoryHandle(directory)) {
    return directory.name
  }
  if (typeof directory !== 'string') {
    return ''
  }
  let path = directory
  while (path.endsWith('/') || path.endsWith('\\')) {
    path = path.slice(0, -1)
  }
  if (!path) {
    return ''
  }
  let lastSeparator = path.lastIndexOf('/')
  if (lastSeparator < 0) {
    lastSeparator = path.lastIndexOf('\\')
  }
  return lastSeparator >= 0 ? path.slice(lastSeparator + 1) : path
}
