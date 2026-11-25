import { DEV_SERVER_URL } from './DebugConfig'

const trimSlash = (value: string): string => {
  let next = value.trim()
  while (next.endsWith('/')) {
    next = next.substring(0, next.length - 1)
  }
  return next
}

const matchesOrigin = (url: string, origin: string): boolean => {
  const base = trimSlash(origin)
  if (base.length === 0) {
    return false
  }
  if (url === base || url.startsWith(`${base}/`) || url.startsWith(`${base}?`) || url.startsWith(`${base}#`)) {
    return true
  }
  return false
}

/** Packaged app, loopback, or the Vite dev server. */
export const isAppDocumentUrl = (url: string): boolean => {
  if (matchesOrigin(url, 'https://localhost') || matchesOrigin(url, 'http://localhost') ||
    matchesOrigin(url, 'https://127.0.0.1') || matchesOrigin(url, 'http://127.0.0.1')) {
    return true
  }
  if (DEV_SERVER_URL.length > 0 && matchesOrigin(url, DEV_SERVER_URL)) {
    return true
  }
  return false
}

/** http(s) page that would replace the reader if loaded in the main Web. */
export const isExternalWebUrl = (url: string): boolean => {
  if (!(url.startsWith('http://') || url.startsWith('https://'))) {
    return false
  }
  return !isAppDocumentUrl(url)
}
