export type SyncStorageOrigin = 'local' | 'server'

export type SyncTableLocalRow = {
  key: string
  value: unknown
}

/**
 * One table owns its keys, payload conversion, and optional file prep.
 * Adding or removing a driver does not change other tables.
 */
export type ISyncTableDriver = {
  name: string
  autoSyncOnChange: boolean
  list: (ownerId: string) => Promise<Map<string, unknown>>
  get: (ownerId: string, key: string) => Promise<unknown>
  set: (ownerId: string, key: string, value: unknown, from?: SyncStorageOrigin) => Promise<void>
  delete: (ownerId: string, key: string, from?: SyncStorageOrigin) => Promise<void>
  toPayload: (key: string, value: unknown, channelId?: string) => Promise<unknown>
  fromPayload: (key: string, payload: unknown) => Promise<SyncTableLocalRow | undefined>
  simpleIdOf: (key: string, value: unknown) => string | undefined
  preparePush?: (channelId: string, key: string, value: unknown) => Promise<unknown>
}
