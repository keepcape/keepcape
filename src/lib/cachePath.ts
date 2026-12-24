export const CACHE_ROOT_DIR = 'keepcape/cache'
export const LIBRARY_ROOT_DIR = 'keepcape/books'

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

const storagePath = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')

/** App-owned imported books. Not the download cache under keepcape/cache/books. */
export const isLibraryBookPath = (path: string) =>
  /(^|\/)keepcape\/books(\/|$)/i.test(storagePath(path))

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
