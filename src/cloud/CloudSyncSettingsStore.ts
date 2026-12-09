import { asStorageBackendId, type StorageBackendId } from '@/object-store'
import type { IKVStorage } from '@/storage/IKVStorage'
import { asBookSyncScope, type BookSyncScope } from './bookSyncScope'
import type { ICloudSyncSettings } from './ICloudSyncSettings'

const SETTINGS_TABLE = 'cloud-sync-settings'

export type CloudSyncSettings = {
  maxDataUpdateTime?: Date | string
  lastCloudSynchronizationDate?: Date | string
  bookSyncScope: BookSyncScope
  storageBackend: StorageBackendId
  storageEpoch: number
}

const DEFAULTS: CloudSyncSettings = {
  bookSyncScope: 'all',
  storageBackend: 'official',
  storageEpoch: 1,
}

const asEpoch = (value: unknown) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 1 ? Math.floor(parsed) : DEFAULTS.storageEpoch
}

/**
 * Device-local sync timestamps. Book scope and storage backend cache the account prefs.
 */
export class CloudSyncSettingsStore implements ICloudSyncSettings {
  maxDataUpdateTime?: Date | string
  lastCloudSynchronizationDate?: Date | string
  bookSyncScope: BookSyncScope = DEFAULTS.bookSyncScope
  storageBackend: StorageBackendId = DEFAULTS.storageBackend
  storageEpoch = DEFAULTS.storageEpoch

  constructor(private readonly storage: IKVStorage) {}

  hydrate = async () => {
    const stored = await this.storage.getAll<unknown>(SETTINGS_TABLE)
    this.maxDataUpdateTime = (stored.get('maxDataUpdateTime') as Date | string | undefined) ?? undefined
    this.lastCloudSynchronizationDate =
      (stored.get('lastCloudSynchronizationDate') as Date | string | undefined) ?? undefined
    this.bookSyncScope = asBookSyncScope(stored.get('bookSyncScope'))
    this.storageBackend = asStorageBackendId(stored.get('storageBackend'))
    this.storageEpoch = asEpoch(stored.get('storageEpoch'))
  }

  applyAccountPrefs = async (prefs: {
    bookSyncScope?: unknown
    storageBackend?: unknown
  }) => {
    await this.setBookSyncScope(asBookSyncScope(prefs.bookSyncScope))
    await this.setStorageBackend(asStorageBackendId(prefs.storageBackend))
  }

  setMaxDataUpdateTime = async (value: Date | string | undefined) => {
    this.maxDataUpdateTime = value
    if (value == null) {
      await this.storage.delete(SETTINGS_TABLE, 'maxDataUpdateTime', 'server')
      return
    }
    await this.storage.set(SETTINGS_TABLE, 'maxDataUpdateTime', value, 'server')
  }

  setLastCloudSynchronizationDate = async (value: Date) => {
    this.lastCloudSynchronizationDate = value
    await this.storage.set(SETTINGS_TABLE, 'lastCloudSynchronizationDate', value, 'server')
  }

  setBookSyncScope = async (scope: BookSyncScope) => {
    this.bookSyncScope = scope
    await this.storage.set(SETTINGS_TABLE, 'bookSyncScope', scope, 'server')
  }

  setStorageBackend = async (backend: StorageBackendId) => {
    this.storageBackend = backend
    await this.storage.set(SETTINGS_TABLE, 'storageBackend', backend, 'server')
  }

  bumpStorageEpoch = async () => {
    this.storageEpoch += 1
    await this.storage.set(SETTINGS_TABLE, 'storageEpoch', this.storageEpoch, 'server')
  }
}
