import { getHostContext, hasHostContext } from '@/hostContext'
import type { IApiClient } from '@/network/IApiClient'
import type { OauthPlatform, OauthScopeType } from '@/user/types'
import type { IAccount } from './IAccount'
import { asApiResult } from './apiResult'
import { readNetdiskAccessToken, removeNetdiskCredential } from './netdiskCredentials'

export type OauthBindingDeps = {
  apiClient: IApiClient
  account: IAccount
}

export class OauthBinding {
  constructor(private readonly deps: OauthBindingDeps) {}

  removeOauth = async (platformName: OauthPlatform, scopeType: OauthScopeType) => {
    if (scopeType === 'netdisk') {
      if (!hasHostContext()) {
        return false
      }
      return removeNetdiskCredential(this.deps.apiClient, getHostContext().storage.kv, platformName)
    }
    const user = await this.deps.account.getUser()
    if (!user) {
      return false
    }
    const index = user.oauths?.findIndex(
      (item) => item.platformName === platformName && item.scopeType === scopeType,
    )
    if (index == null || index < 0) {
      return false
    }
    const dataJson = JSON.stringify({
      refreshToken: user.refreshToken,
      platformName,
      scopeType,
    })
    const result = asApiResult(
      await this.deps.apiClient.post('/reader/passport/removeoauth', { dataJson }, true),
    )
    if (!result?.success) {
      return false
    }
    user.oauths?.splice(index, 1)
    await this.deps.account.saveUser(user)
    return true
  }

  /** Read a netdisk access token into the device store. */
  loadNetdiskOauth = async (platformName: OauthPlatform) => {
    const accessToken = await readNetdiskAccessToken(platformName, true)
    return !!accessToken
  }

  checkNetdiskAuthorized = async (platformName: OauthPlatform, forceRefresh?: boolean) => {
    const accessToken = await readNetdiskAccessToken(platformName, forceRefresh)
    return !!accessToken
  }
}
