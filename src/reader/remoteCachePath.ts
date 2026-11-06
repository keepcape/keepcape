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

export const remoteCacheFileName = (input: {
  simpleId?: string
  extension?: string
  fallbackName?: string
}) => {
  const id = input.simpleId?.trim() || ''
  const extension = input.extension?.trim() || ''
  const fileName = `${id}${extension}`.toLowerCase()
  if (fileName) {
    return fileName
  }
  return (input.fallbackName || '').toLowerCase()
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
