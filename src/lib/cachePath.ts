export const CACHE_ROOT_DIR = 'keepcape/cache'
export const LIBRARY_ROOT_DIR = 'keepcape/books'
export const COVERS_ROOT_DIR = 'keepcape/covers'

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

/** App-owned cover files. Not cache, and not the imported-book library. */
export const isCoverPath = (path: string) =>
  /(^|\/)keepcape\/covers(\/|$)/i.test(storagePath(path))

export const coverFileName = (path: string) => {
  const normalized = storagePath(path)
  const index = normalized.lastIndexOf('/')
  return index >= 0 ? normalized.slice(index + 1) : normalized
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
