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
