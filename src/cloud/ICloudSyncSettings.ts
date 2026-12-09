import type { StorageBackendId } from '@/object-store'
import type { BookSyncScope } from './bookSyncScope'

export type ICloudSyncSettings = {
  maxDataUpdateTime?: Date | string
  lastCloudSynchronizationDate?: Date | string
  bookSyncScope: BookSyncScope
  storageBackend: StorageBackendId
  storageEpoch: number
  hydrate: () => Promise<void>
  applyAccountPrefs: (prefs: {
    bookSyncScope?: unknown
    storageBackend?: unknown
  }) => Promise<void>
  setMaxDataUpdateTime: (value: Date | string | undefined) => Promise<void>
  setLastCloudSynchronizationDate: (value: Date) => Promise<void>
  setBookSyncScope: (scope: BookSyncScope) => Promise<void>
  setStorageBackend: (backend: StorageBackendId) => Promise<void>
  bumpStorageEpoch: () => Promise<void>
}
