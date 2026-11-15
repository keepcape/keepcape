const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])

const locationHeader = (headers: Record<string, string> | undefined) => {
  if (!headers) {
    return ''
  }
  const found = Object.entries(headers).find(([key]) => key.toLowerCase() === 'location')
  return found?.[1]?.trim() ?? ''
}

/** Next URL for a redirect response. Empty when the response should be returned as-is. */
export const redirectTarget = (
  status: number,
  headers: Record<string, string> | undefined,
  currentUrl: string,
): string => {
  if (!REDIRECT_STATUSES.has(status)) {
    return ''
  }
  const location = locationHeader(headers)
  if (!location) {
    return ''
  }
  try {
    return new URL(location, currentUrl).href
  } catch {
    return ''
  }
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return ''
  }
}

const headerEntries = (headers: Headers | Record<string, string> | undefined) => {
  if (!headers) {
    return [] as Array<[string, string]>
  }
  if (typeof (headers as Headers).forEach === 'function' && !Array.isArray(headers)) {
    const entries: Array<[string, string]> = []
    ;(headers as Headers).forEach((value, key) => {
      entries.push([key, value])
    })
    if (entries.length > 0) {
      return entries
    }
  }
  return Object.entries(headers as Record<string, string>)
}

/**
 * Headers for one hop.
 * `Range` and `User-Agent` stay on every hop.
 * `Authorization` stays only while the host does not change.
 */
export const headersForRedirectHop = (
  headers: Headers | Record<string, string> | undefined,
  fromUrl: string,
  toUrl: string,
  range?: string,
) => {
  const next: Record<string, string> = {}
  const sameHost = hostOf(fromUrl) === hostOf(toUrl)
  for (const [key, value] of headerEntries(headers)) {
    const name = key.toLowerCase()
    if (name === 'range') {
      continue
    }
    if (name === 'authorization' && !sameHost) {
      continue
    }
    next[key] = String(value)
  }
  if (range) {
    next.Range = range
  }
  return next
}
