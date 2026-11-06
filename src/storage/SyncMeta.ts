/**
 * Sync fields stamped onto persisted rows.
 * Domain types (Mark, Progress, …) stay free of these; storage stores {@link Syncable}.
 */
export type SyncMeta = {
  ownerId?: string
  serverTime?: Date | string | null
}

export type Syncable<T> = T & SyncMeta
