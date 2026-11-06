/**
 * OPFS-style relative paths stored under the app cache directory.
 * Segments are cleaned in place so `spine-texts/<id>.json` stays a stable key.
 * Absolute URLs, filesystem paths, and `..` are rejected.
 */
export const toStableCacheRelativePath = (path: string): string | undefined => {
  const trimmed = path.trim()
  if (!trimmed || trimmed.includes('://') || trimmed.startsWith('/') || trimmed.startsWith('\\')) {
    return undefined
  }
  const segments = trimmed.split(/[/\\]+/).filter((segment) => segment.length > 0 && segment !== '.')
  if (segments.length === 0 || segments.some((segment) => segment === '..')) {
    return undefined
  }
  const sanitized = segments.map((segment) => sanitizeCacheSegment(segment))
  if (sanitized.some((segment) => segment.length === 0 || segment === '.' || segment === '..')) {
    return undefined
  }
  return sanitized.join('/')
}

export type CacheListEntry = {
  name: string
  type: 'file' | 'directory'
}

/** Next path segment from a directory listing. A missing name is a cache miss, not an error. */
export const nextCacheSegment = <T extends CacheListEntry>(
  entries: readonly T[] | undefined,
  segment: string,
  isLast: boolean,
): T | undefined => {
  if (!entries) {
    return undefined
  }
  const found = entries.find((entry) => entry.name === segment)
  if (!found) {
    return undefined
  }
  if (!isLast && found.type !== 'directory') {
    return undefined
  }
  return found
}

const sanitizeCacheSegment = (segment: string) =>
  segment.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, '_')
