import { getHostContext, hasHostContext } from '@/hostContext'

export const BOOKS_CACHE_DIR = 'books'
export const TTS_CACHE_DIR = 'tts'
export const CACHE_ROOT_DIR = 'keepcape/cache'
export const LIBRARY_ROOT_DIR = 'keepcape/books'

const storagePath = (path: string) => path.replace(/\\/g, '/').replace(/\/+$/, '')

/** App-owned imported books. Not the download cache under keepcape/cache/books. */
export const isLibraryBookPath = (path: string) =>
  /(^|\/)keepcape\/books(\/|$)/i.test(storagePath(path))

/** A downloaded book file that can be fetched again. */
export const isCacheBookPath = (path: string) =>
  /(^|\/)keepcape\/cache\/books(\/|$)/i.test(storagePath(path))

export const joinRemoteCachePath = (cacheDir: string, fileName: string) => {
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
  return joinRemoteCachePath(root, name)
}

export const resolveCachePath = async (relative: string) => {
  const name = relative.trim()
  if (!name) {
    return ''
  }
  if (!hasHostContext()) {
    return name
  }
  const cacheDir = (await getHostContext().fileVisitor.getCacheDirectory())?.trim() ?? ''
  return placeInCache(cacheDir, name)
}

const parentPath = (path: string) => {
  const index = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return index > 0 ? path.slice(0, index) : ''
}

const relocateLegacyFile = async (legacy: string, next: string) => {
  if (!legacy || !next || legacy === next || !hasHostContext()) {
    return
  }
  const visitor = getHostContext().fileVisitor
  if (typeof visitor.exists !== 'function' || typeof visitor.moveFile !== 'function') {
    return
  }
  try {
    if (await visitor.exists(next) || !(await visitor.exists(legacy))) {
      return
    }
    const parent = parentPath(next)
    if (parent) {
      await visitor.createDirectory(parent).catch(() => undefined)
    }
    await visitor.moveFile(legacy, next)
  } catch {
    // The new path is still the place new bytes are written.
  }
}

/** Windows file names reject these. A provisional id such as `googledrive:file` includes a colon. */
const ILLEGAL_FILE_NAME = /[<>:"/\\|?*\u0000-\u001f]/g
const MAX_CACHE_NAME = 180

const cacheToken = (value: string) => {
  let hash = 5381
  for (let index = 0; index < value.length; index += 1) {
    hash = ((hash << 5) + hash + value.charCodeAt(index)) >>> 0
  }
  return hash.toString(16)
}

const safeCacheName = (name: string) => name.replace(ILLEGAL_FILE_NAME, '_').toLowerCase()

export const remoteCacheFileName = (input: {
  simpleId?: string
  extension?: string
  fallbackName?: string
}) => {
  const id = input.simpleId?.trim() || ''
  const extension = input.extension?.trim() || ''
  const raw = `${id}${extension}` || input.fallbackName || ''
  const fileName = safeCacheName(raw)
  if (!fileName) {
    return ''
  }
  if (fileName.length <= MAX_CACHE_NAME) {
    return fileName
  }
  const token = cacheToken(raw.toLowerCase())
  const ext = safeCacheName(extension)
  const headLength = Math.max(1, MAX_CACHE_NAME - token.length - ext.length - 1)
  return `${fileName.slice(0, headLength)}_${token}${ext}`
}

export const composeRemoteCachePath = async (input: {
  simpleId?: string
  extension?: string
  fallbackName?: string
}) => {
  const fileName = remoteCacheFileName(input)
  if (!fileName) {
    return ''
  }
  if (!hasHostContext()) {
    return joinRemoteCachePath(BOOKS_CACHE_DIR, fileName)
  }
  const cacheDir = (await getHostContext().fileVisitor.getCacheDirectory())?.trim() ?? ''
  const legacy = joinRemoteCachePath(cacheDir, fileName)
  const next = joinRemoteCachePath(joinRemoteCachePath(cacheDir, BOOKS_CACHE_DIR), fileName)
  await relocateLegacyFile(legacy, next)
  await relocateLegacyFile(`${legacy}.part`, `${next}.part`)
  return next
}
