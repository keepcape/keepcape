import type { IApiClient } from '@/network/IApiClient'
import type { Oauth, OauthPlatform, OauthScopeType } from '@/user/types'
import { findOauth } from '@/user/userQueries'
import type { IAccount } from './IAccount'
import { asApiResult } from './apiResult'

export type OauthBindingDeps = {
  apiClient: IApiClient
  account: IAccount
}

export class OauthBinding {
  constructor(private readonly deps: OauthBindingDeps) {}

  removeOauth = async (platformName: OauthPlatform, scopeType: OauthScopeType) => {
    const user = await this.deps.account.getUser()
    if (!user) {
      return
    }
    const index = user.oauths?.findIndex(
      (item) => item.platformName === platformName && item.scopeType === scopeType,
    )
    if (index == null || index < 0) {
      return
    }
    const dataJson = JSON.stringify({
      refreshToken: user.refreshToken,
      platformName,
      scopeType,
    })
    const result = asApiResult(
      await this.deps.apiClient.post('/reader/passport/removeoauth', { dataJson }, true),
    )
    if (result?.success) {
      user.oauths.splice(index, 1)
      await this.deps.account.saveUser(user)
    }
  }

  /** Read the server netdisk oauth even when this device has not stored an access token yet. */
  loadNetdiskOauth = async (platformName: OauthPlatform) => {
    const user = await this.deps.account.getUser()
    if (!user?.refreshToken) {
      return false
    }
    const dataJson = JSON.stringify({
      refreshToken: user.refreshToken,
      platformName,
    })
    const result = asApiResult<Oauth>(
      await this.deps.apiClient.post('/reader/passport/getoauth', { dataJson }, true),
    )
    if (!result?.success || !result.data?.accessToken) {
      return false
    }
    const latest = await this.deps.account.getUser()
    if (!latest) {
      return false
    }
    const next: Oauth = {
      ...result.data,
      platformName,
      scopeType: 'netdisk',
    }
    const oauths = latest.oauths ? [...latest.oauths] : []
    const index = oauths.findIndex(
      (item) => item.platformName === platformName && item.scopeType === 'netdisk',
    )
    if (index >= 0) {
      oauths.splice(index, 1, { ...oauths[index], ...next })
    } else {
      oauths.push(next)
    }
    await this.deps.account.saveUser({ ...latest, oauths })
    return true
  }

  checkNetdiskAuthorized = async (
    platformName: OauthPlatform,
    forceRefresh?: boolean,
    abortController?: AbortController,
  ) => {
    const user = await this.deps.account.getUser()
    const oauth = findOauth(platformName, 'netdisk')
    if (!oauth?.accessToken || !oauth.platformName || !oauth.accessTokenExpiry) {
      return false
    }
    const accessTokenExpiry =
      typeof oauth.accessTokenExpiry === 'string'
        ? new Date(oauth.accessTokenExpiry)
        : oauth.accessTokenExpiry
    if (forceRefresh || accessTokenExpiry.getTime() <= Date.now() - 120 * 1000) {
      const dataJson = JSON.stringify({
        refreshToken: user?.refreshToken,
        platformName: oauth.platformName,
      })
      const result = asApiResult<Oauth>(
        await this.deps.apiClient.post(
          '/reader/passport/getoauth',
          { dataJson },
          true,
          undefined,
          { abortController },
        ),
      )
      if (!result?.success) {
        return false
      }
      const newOauth = result.data
      const latest = await this.deps.account.getUser()
      let index = latest?.oauths?.findIndex((item) => item.id != null && item.id === newOauth?.id)
      if ((index == null || index < 0) && latest?.oauths && newOauth) {
        index = latest.oauths.findIndex(
          (item) => item.platformName === platformName && item.scopeType === 'netdisk',
        )
      }
      if (latest && newOauth && index != null && index >= 0) {
        latest.oauths.splice(index, 1, newOauth)
        await this.deps.account.saveUser(latest)
      }
    }
    return true
  }
}
