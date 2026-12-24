export type TableDataChangeAction = 'set' | 'delete'

export type TableDataChangePayload = {
  key: string
  content?: unknown
  resource?: unknown
  /** Set on deletes when the removed row still had a successful sync stamp. */
  serverTime?: Date | string
}

/** A sync stamp that still means the row matched the server. Local edits clear it. */
export const syncedServerTime = (value: unknown): Date | string | undefined => {
  if (value == null || typeof value !== 'object') {
    return undefined
  }
  const serverTime = (value as { serverTime?: unknown }).serverTime
  if (serverTime instanceof Date) {
    return Number.isNaN(serverTime.getTime()) ? undefined : serverTime
  }
  if (typeof serverTime !== 'string') {
    return undefined
  }
  const text = serverTime.trim()
  if (!text || text === 'undefined' || text === 'null') {
    return undefined
  }
  return text
}
