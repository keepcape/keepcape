import { asApiResult } from '@/api'
import type { IApiClient } from '@/api/IApiClient'
import type { IStorage } from '@/storage/IStorage'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { Oauth, OauthPlatform } from '@/user/types'
import type { INetdiskCredentials } from './INetdiskCredentials'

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

const readOauth = async (apiClient: IApiClient, payload: Record<string, string>) => {
  const result = asApiResult<Oauth>(
    await apiClient.post('/reader/passport/getoauth', { dataJson: JSON.stringify(payload) }, true),
  )
  if (!result?.success || !result.data?.accessToken?.trim() || !result.data.clientToken?.trim()) {
    return undefined
  }
  return result.data
}

export type NetdiskCredentialsDeps = {
  apiClient: IApiClient
  storage: IStorage
}

export const createNetdiskCredentials = (deps: NetdiskCredentialsDeps): INetdiskCredentials => {
  const store = new NetdiskCredentialStore(deps.storage.kv)

  const remember = async (oauth: Oauth) => {
    const platformName = platformKey(oauth.platformName)
    const clientToken = oauth.clientToken?.trim() ?? ''
    const accessToken = oauth.accessToken?.trim() ?? ''
    if (!platformName || !clientToken || !accessToken) {
      return false
    }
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

  const readAccessToken = async (platformName: OauthPlatform, forceRefresh = false) => {
    const key = platformKey(platformName)
    if (!key) {
      return ''
    }
    const current = await store.get(key)
    if (!current?.clientToken) {
      return ''
    }
    if (!forceRefresh && netdiskAccessIsCurrent(current)) {
      return current.accessToken
    }
    const oauth = await readOauth(deps.apiClient, {
      clientToken: current.clientToken,
      platformName: key,
    })
    if (!oauth) {
      return ''
    }
    const saved = await remember({ ...oauth, platformName: key })
    return saved ? oauth.accessToken?.trim() ?? '' : ''
  }

  const remove = async (platformName: string) => {
    const current = await store.get(platformName)
    if (!current?.clientToken) {
      return false
    }
    const result = asApiResult(
      await deps.apiClient.post(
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

  const takeHandoff = async (customToken: string, platformName: string) => {
    const oauth = await readOauth(deps.apiClient, {
      customToken,
      platformName: platformKey(platformName),
    })
    if (!oauth) {
      return false
    }
    return remember({ ...oauth, platformName })
  }

  return { remember, readAccessToken, remove, takeHandoff }
}

/** Keep the previous helper for callers that already hold apiClient and kv. */
export const removeNetdiskCredential = async (
  apiClient: IApiClient,
  storage: IKVStorage,
  platformName: string,
) => {
  const credentials = createNetdiskCredentials({
    apiClient,
    storage: { kv: storage } as IStorage,
  })
  return credentials.remove(platformName)
}
