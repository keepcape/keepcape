import { getHostContext, hasHostContext } from '@/hostContext'

export const joinRemoteCachePath = (cacheDir: string, fileName: string) => {
  if (!cacheDir) {
    return fileName
  }
  if (cacheDir.endsWith('/') || cacheDir.endsWith('\\')) {
    return `${cacheDir}${fileName}`
  }
  return `${cacheDir}/${fileName}`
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
    return fileName
  }
  const cacheDir = await getHostContext().fileVisitor.getCacheDirectory()
  return joinRemoteCachePath(cacheDir, fileName)
}
