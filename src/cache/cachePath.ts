import type { IFileVisitor } from '@/fileVisitor'

export const joinCachePath = (cacheDir: string, fileName: string) => {
  if (!cacheDir) {
    return fileName
  }
  const separator = cacheDir.includes('\\') && !cacheDir.includes('/') ? '\\' : '/'
  const name = fileName.replace(/[\\/]/g, separator)
  if (cacheDir.endsWith('/') || cacheDir.endsWith('\\')) {
    return `${cacheDir}${name}`
  }
  return `${cacheDir}${separator}${name}`
}

const isAbsolutePath = (path: string) =>
  path.includes('://') || path.startsWith('/') || path.startsWith('\\') || /^[a-zA-Z]:[\\/]/.test(path)

const ignorePathCase = () =>
  (typeof process !== 'undefined' && process.platform === 'win32') ||
  (typeof navigator !== 'undefined' && /windows/i.test(navigator.userAgent))

const pathKey = (path: string) => {
  const normalized = path.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  return ignorePathCase() ? normalized.toLowerCase() : normalized
}

/** Relative feature paths live under the cache root. Absolute paths and an empty root stay as given. */
export const placeInCache = (cacheDir: string, path: string) => {
  const name = path.trim()
  if (!name || isAbsolutePath(name)) {
    return name
  }
  const root = cacheDir.trim()
  if (!root) {
    return name
  }
  const file = pathKey(name)
  const directory = pathKey(root)
  if (file === directory || file.startsWith(`${directory}/`)) {
    return name
  }
  return joinCachePath(root, name)
}

export const resolveCachePath = async (
  visitor: Pick<IFileVisitor, 'getCacheDirectory'> | undefined,
  relative: string,
) => {
  const name = relative.trim()
  if (!name) {
    return ''
  }
  if (!visitor) {
    return name
  }
  const cacheDir = (await visitor.getCacheDirectory())?.trim() ?? ''
  return placeInCache(cacheDir, name)
}
