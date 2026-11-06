import type { BookSyncScope } from '@/cloud/bookSyncScope'
import type { StorageBackendId } from '@/object-store'

export type CloudSyncPrefs = {
  enableCloudDataSync?: boolean
  enableResourceFileSync?: boolean
  bookSyncScope?: BookSyncScope
  storageBackend?: StorageBackendId
}

export type IPassport = {
  /**
   * login
   * @param parameters login parameters
   * @param callbacks login callbacks
   * @returns login result
   */
  login: (
    parameters: OauthAuthorizeParameters | OfficialAuthorizeParameters,
    callbacks?: AuthorizeCallbacks,
  ) => Promise<void>

  /**
   * logout
   * @param callbacks logout callbacks
   * @returns logout result
   */
  logout: (callbacks?: LogoutCallbacks) => Promise<void>

  updateSyncState: (prefs: CloudSyncPrefs) => Promise<boolean>
}

export type AuthorizeCallbacks = {
  success?: () => Promise<void>
  failed?: () => Promise<void>
}

export type LogoutCallbacks = {
  success?: () => Promise<void>
  failed?: () => Promise<void>
}

export class OauthAuthorizeParameters {
  platform: string
  netdisk?: boolean

  constructor(platform: string, netdisk?: boolean) {
    this.platform = platform
    this.netdisk = netdisk
  }
}

export class OfficialAuthorizeParameters {
  account: string
  accountType: string
  password?: string
  autoRegistration?: boolean
  passwordType?: string

  constructor(
    account: string,
    accountType: string,
    password?: string,
    autoRegistration?: boolean,
    passwordType?: string,
  ) {
    this.account = account
    this.accountType = accountType
    this.password = password
    this.autoRegistration = autoRegistration
    this.passwordType = passwordType
  }
}
