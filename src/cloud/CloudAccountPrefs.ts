import { asApiResult } from '@/api'
import type { IApiClient } from '@/api/IApiClient'
import type { IAccount } from '@/account'
import type { StorageBackendId } from '@/object-store'
import type { BookSyncScope } from './bookSyncScope'

export type CloudSyncPrefs = {
  enableCloudDataSync?: boolean
  enableResourceFileSync?: boolean
  bookSyncScope?: BookSyncScope
  storageBackend?: StorageBackendId
}

export interface ICloudAccountPrefs {
  update: (prefs: CloudSyncPrefs) => Promise<boolean>
}

export type CloudAccountPrefsDeps = {
  apiClient: IApiClient
  account: IAccount
}

/** Writes cloud sync preferences onto the signed-in user. */
export class CloudAccountPrefs implements ICloudAccountPrefs {
  constructor(private readonly deps: CloudAccountPrefsDeps) {}

  update = async (prefs: CloudSyncPrefs) => {
    const user = await this.deps.account.getUser()
    if (!user) {
      return false
    }
    const payload: CloudSyncPrefs = {}
    if (prefs.enableCloudDataSync !== undefined) {
      payload.enableCloudDataSync = prefs.enableCloudDataSync
    }
    if (prefs.enableResourceFileSync !== undefined) {
      payload.enableResourceFileSync = prefs.enableResourceFileSync
    }
    if (prefs.bookSyncScope !== undefined) {
      payload.bookSyncScope = prefs.bookSyncScope
    }
    if (prefs.storageBackend !== undefined) {
      payload.storageBackend = prefs.storageBackend
    }
    if (Object.keys(payload).length === 0) {
      return true
    }
    const result = asApiResult(await this.deps.apiClient.post('/reader/user/update', {
      dataJson: JSON.stringify(payload),
    }))
    if (!result?.success) {
      return false
    }
    if (payload.enableCloudDataSync !== undefined) {
      user.enableCloudDataSync = payload.enableCloudDataSync
    }
    if (payload.enableResourceFileSync !== undefined) {
      user.enableResourceFileSync = payload.enableResourceFileSync
    }
    if (payload.bookSyncScope !== undefined) {
      user.bookSyncScope = payload.bookSyncScope
    }
    if (payload.storageBackend !== undefined) {
      user.storageBackend = payload.storageBackend
    }
    await this.deps.account.saveUser(user, false)
    return true
  }
}
