/** One synced row. Official, drive, and WebDAV channels share this envelope. */
export type SyncRecordJson = {
  tableName: string
  key: string
  updatedAt: number
  deleted: boolean
  payload?: unknown
}

export type ParsedSyncRecordJson =
  | { kind: 'envelope'; record: SyncRecordJson }
  | { kind: 'legacy'; payload: unknown }

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === 'object' && !Array.isArray(value)

const asUpdatedAt = (value: unknown) => {
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value
  }
  if (typeof value === 'string' && value.trim()) {
    const time = new Date(value).getTime()
    return Number.isNaN(time) ? undefined : time
  }
  return undefined
}

export const isSyncRecordJson = (value: unknown): value is SyncRecordJson => {
  if (!isPlainObject(value)) {
    return false
  }
  return (
    typeof value.tableName === 'string' &&
    value.tableName.trim().length > 0 &&
    typeof value.key === 'string' &&
    value.key.trim().length > 0 &&
    typeof value.updatedAt === 'number' &&
    Number.isFinite(value.updatedAt) &&
    typeof value.deleted === 'boolean'
  )
}

/** New pushes always write the envelope. Pull still accepts a legacy bare row. */
export const parseSyncRecordJson = (
  value: unknown,
  fallback?: { tableName?: string; key?: string; updatedAt?: unknown },
): ParsedSyncRecordJson | undefined => {
  const parsed = typeof value === 'string' ? parseJsonText(value) : value
  if (parsed === undefined) {
    return undefined
  }
  if (isSyncRecordJson(parsed)) {
    return { kind: 'envelope', record: parsed }
  }
  if (!isPlainObject(parsed)) {
    return undefined
  }
  const tableName = typeof parsed.tableName === 'string' ? parsed.tableName.trim() : ''
  const key = typeof parsed.key === 'string' ? parsed.key.trim() : ''
  const updatedAt = asUpdatedAt(parsed.updatedAt)
  if (tableName && key && updatedAt !== undefined && typeof parsed.deleted === 'boolean') {
    return {
      kind: 'envelope',
      record: {
        tableName,
        key,
        updatedAt,
        deleted: parsed.deleted,
        payload: parsed.payload,
      },
    }
  }
  if (fallback?.tableName && fallback.key) {
    return { kind: 'legacy', payload: parsed }
  }
  return { kind: 'legacy', payload: parsed }
}

export const stringifySyncRecordJson = (record: SyncRecordJson) => JSON.stringify(record)

export const createSyncRecordJson = (input: {
  tableName: string
  key: string
  updatedAt?: number
  deleted?: boolean
  payload?: unknown
}): SyncRecordJson => ({
  tableName: input.tableName,
  key: input.key,
  updatedAt: input.updatedAt ?? Date.now(),
  deleted: input.deleted === true,
  payload: input.deleted === true ? undefined : input.payload,
})

const parseJsonText = (text: string) => {
  const trimmed = text.trim()
  if (!trimmed) {
    return undefined
  }
  try {
    return JSON.parse(trimmed) as unknown
  } catch {
    return undefined
  }
}
