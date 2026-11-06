import type { IApiClient } from '@/network/IApiClient'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { Oauth, OauthPlatform } from '@/user/types'
import { isLoggedIn } from '@/user/userQueries'
import type { IAccount } from './IAccount'
import { asApiResult } from './apiResult'
import { getHostContext, hasHostContext } from '@/hostContext'

const TABLE = 'netdisk-credentials'

/** Refresh before the access token is inside this window. */
export const NETDISK_REFRESH_LEAD_MS = 2 * 60 * 1000

export type NetdiskCredential = {
  platformName: string
  accessToken: string
  accessTokenExpiry?: Date | string
  clientToken: string
  id?: string
  scopeType: 'netdisk'
}

export class NetdiskCredentialStore {
  constructor(private readonly storage: IKVStorage) {}

  get = async (platformName: string) => {
    const key = platformKey(platformName)
    if (!key) {
      return undefined
    }
    const stored = await this.storage.get<NetdiskCredential>(TABLE, key)
    if (!stored?.clientToken || !stored.accessToken) {
      return undefined
    }
    return stored
  }

  save = async (credential: NetdiskCredential) => {
    const key = platformKey(credential.platformName)
    if (!key || !credential.clientToken || !credential.accessToken) {
      return
    }
    await this.storage.set(TABLE, key, { ...credential, platformName: key, scopeType: 'netdisk' })
  }

  remove = async (platformName: string) => {
    const key = platformKey(platformName)
    if (!key) {
      return
    }
    await this.storage.delete(TABLE, key)
  }
}

export const platformKey = (platformName: string | undefined) => platformName?.trim().toLowerCase() ?? ''

export const netdiskAccessIsCurrent = (
  credential: Pick<NetdiskCredential, 'accessToken' | 'clientToken' | 'accessTokenExpiry'> | undefined,
  now = Date.now(),
) => {
  if (!credential?.accessToken?.trim() || !credential.clientToken?.trim() || !credential.accessTokenExpiry) {
    return false
  }
  const expiry = new Date(credential.accessTokenExpiry).getTime()
  return Number.isFinite(expiry) && expiry - now > NETDISK_REFRESH_LEAD_MS
}

export const rememberNetdiskOauth = async (oauth: Oauth) => {
  if (!hasHostContext()) {
    return false
  }
  const platformName = platformKey(oauth.platformName)
  const clientToken = oauth.clientToken?.trim() ?? ''
  const accessToken = oauth.accessToken?.trim() ?? ''
  if (!platformName || !clientToken || !accessToken) {
    return false
  }
  const store = new NetdiskCredentialStore(getHostContext().storage.kv)
  await store.save({
    platformName,
    clientToken,
    accessToken,
    accessTokenExpiry: oauth.accessTokenExpiry,
    id: oauth.id == null ? undefined : String(oauth.id),
    scopeType: 'netdisk',
  })
  return true
}

const readOauth = async (apiClient: IApiClient, payload: Record<string, string>) => {
  const result = asApiResult<Oauth>(
    await apiClient.post('/reader/passport/getoauth', { dataJson: JSON.stringify(payload) }, true),
  )
  if (!result?.success || !result.data?.accessToken?.trim() || !result.data.clientToken?.trim()) {
    return undefined
  }
  return result.data
}

const importLegacyNetdiskOauth = async (
  store: NetdiskCredentialStore,
  apiClient: IApiClient,
  account: IAccount,
  platformName: string,
) => {
  if (!isLoggedIn()) {
    return undefined
  }
  const user = await account.getUser()
  const refreshToken = user?.refreshToken?.trim() ?? ''
  if (!refreshToken) {
    return undefined
  }
  const oauth = await readOauth(apiClient, { refreshToken, platformName })
  if (!oauth) {
    return undefined
  }
  const saved = await rememberNetdiskOauth({ ...oauth, platformName })
  if (!saved) {
    return undefined
  }
  return store.get(platformName)
}

/** Access token from the device store. Expired tokens are refreshed with getoauth, not from user.oauths. */
export const readNetdiskAccessToken = async (platformName: OauthPlatform, forceRefresh = false) => {
  if (!hasHostContext()) {
    return ''
  }
  const key = platformKey(platformName)
  if (!key) {
    return ''
  }
  const { apiClient, account, storage } = getHostContext()
  const store = new NetdiskCredentialStore(storage.kv)
  let current = await store.get(key)
  if (!current?.clientToken) {
    current = await importLegacyNetdiskOauth(store, apiClient, account, key)
  }
  if (!current?.clientToken) {
    return ''
  }
  if (!forceRefresh && netdiskAccessIsCurrent(current)) {
    return current.accessToken
  }
  const oauth = await readOauth(apiClient, {
    clientToken: current.clientToken,
    platformName: key,
  })
  if (!oauth) {
    return ''
  }
  const saved = await rememberNetdiskOauth({ ...oauth, platformName: key })
  return saved ? oauth.accessToken?.trim() ?? '' : ''
}

export const removeNetdiskCredential = async (
  apiClient: IApiClient,
  storage: IKVStorage,
  platformName: string,
) => {
  const store = new NetdiskCredentialStore(storage)
  const current = await store.get(platformName)
  if (!current?.clientToken) {
    return false
  }
  const result = asApiResult(
    await apiClient.post(
      '/reader/passport/removeoauth',
      {
        dataJson: JSON.stringify({
          clientToken: current.clientToken,
          platformName: platformKey(platformName),
          scopeType: 'netdisk',
        }),
      },
      true,
    ),
  )
  if (!result?.success) {
    return false
  }
  await store.remove(platformName)
  return true
}

/** Native shell polls this once after the in-app browser finishes a netdisk consent. */
export const takeNetdiskHandoff = async (apiClient: IApiClient, customToken: string, platformName: string) => {
  const oauth = await readOauth(apiClient, {
    customToken,
    platformName: platformKey(platformName),
  })
  if (!oauth) {
    return false
  }
  return rememberNetdiskOauth({ ...oauth, platformName })
}
