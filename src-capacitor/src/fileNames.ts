export const decodePercentEncodedFileName = (fileName: string): string => {
  if (!fileName || !fileName.includes('%')) {
    return fileName
  }
  try {
    return decodeURIComponent(fileName)
  } catch {
    return fileName
  }
}

/**
 * Capacitor Filesystem.getUri() returns file:// URLs whose path is already
 * percent-encoded. FileChunk then encodeURIComponent()s the whole URL again
 * (`%` → `%25`), so the native server looks for a literal `%E3%80%8A...` name.
 * Decode once here so RandomAccessFile sees the real filename.
 *
 * Do not use `new URL().pathname`: WebView may already decode it, then the
 * `%` check fails and the encoded URL is returned unchanged.
 */
export const decodePercentEncodedFileUrlIfNeeded = (pathOrUrl: string): string => {
  if (!pathOrUrl || !pathOrUrl.includes('%')) {
    return pathOrUrl
  }
  const trimmed = pathOrUrl.trim()
  const scheme = /^file:\/\//i.exec(trimmed)
  if (!scheme) {
    return pathOrUrl
  }
  const rest = trimmed.slice(scheme[0].length)
  if (!rest.includes('%')) {
    return pathOrUrl
  }
  try {
    return `file://${decodeURIComponent(rest)}`
  } catch {
    return pathOrUrl
  }
}

export const toFileChunkPath = (path: string, platform: string) => {
  const normalized = decodePercentEncodedFileUrlIfNeeded(path)
  if (platform !== 'android') {
    return normalized.replace('file:///', '')
  }
  return normalized
}
