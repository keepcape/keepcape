const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object'

const asText = (value: unknown): string => {
  if (typeof value !== 'string') {
    return ''
  }
  const text = value.trim()
  return text && text !== '[object Object]' ? text : ''
}

export const toErrorMessage = (error: unknown, fallback = 'Unknown error'): string => {
  if (typeof error === 'string') {
    return asText(error) || fallback
  }
  if (error instanceof Error) {
    return asText(error.message) || fallback
  }
  if (!isRecord(error)) {
    return fallback
  }
  const fromErrorField = asText(error.error)
  if (fromErrorField) {
    return fromErrorField
  }
  const fromMessage = asText(error.message)
  if (fromMessage) {
    return fromMessage
  }
  if (error.error !== undefined && error.error !== error) {
    const nested = toErrorMessage(error.error, '')
    if (nested) {
      return nested
    }
  }
  if (error.message !== undefined && error.message !== error) {
    const nested = toErrorMessage(error.message, '')
    if (nested) {
      return nested
    }
  }
  return fallback
}
