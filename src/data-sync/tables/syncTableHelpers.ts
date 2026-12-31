export const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

export const cloneRecord = <T>(value: T): T => {
  if (!isPlainObject(value)) {
    return value
  }
  return { ...value } as T
}

export const toMap = <T>(items: T[], keyOf: (item: T) => string) => {
  const map = new Map<string, unknown>()
  for (const item of items) {
    const key = keyOf(item)
    if (key) {
      map.set(key, item)
    }
  }
  return map
}

export const stripLocalSyncFields = (value: unknown) => {
  if (!isPlainObject(value)) {
    return value
  }
  const next = { ...value }
  delete next.serverTime
  delete next.ownerId
  delete next.updatedAt
  delete next.syncedAtByChannel
  return next
}

export const asIssueDateText = (value: unknown) => {
  if (typeof value === 'string') {
    return value
  }
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString()
  }
  return undefined
}
