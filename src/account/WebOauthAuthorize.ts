import { getUuid } from '@foxycape/core/kernal/common/uuid'
import type { IEventEmitter } from '@foxycape/core/kernal'
import type { IApiClient } from '@/network/IApiClient'
import type { Oauth, User } from '@/user/types'
import { isLoggedIn } from '@/user/userQueries'
import { UserEventNames } from '@/user/UserEventNames'
import type { IAccount } from './IAccount'
import { createAuthorizeRedirectUrl } from './authorizeRedirect'
import { rememberNetdiskOauth } from './netdiskCredentials'
import { takeReservedOauthPopup, watchOauthPopupClosed } from './oauthPopup'
import type { AuthorizeCallbacks } from './IPassport'

export const PublicChannelId = 'lhx-FB112DD7-AE9F-48AD-9090-E98A6F0EFF91'

type AuthorizeWindow = Window & {
  customToken?: string
}

type AuthorizeEntry = {
  authorizeWindow: AuthorizeWindow
  successCallback?: () => Promise<void>
  failedCallback?: () => Promise<void>
  stopWatch?: () => void
  netdisk: boolean
  oauthName: string
}

export type IOauthAuthorize = {
  authorize: (oauthName: string, netdisk: boolean, callbacks?: AuthorizeCallbacks) => Promise<void>
}

export type WebOauthAuthorizeDeps = {
  apiClient: IApiClient
  account: IAccount
  events: IEventEmitter
  openWindow?: () => Window | null
  /** Hosts whose script `close()` does not destroy the native popup. */
  closeWindow?: (target: Window | null) => void
}

export class WebOauthAuthorize implements IOauthAuthorize {
  private readonly authorizeMap = new Map<string, AuthorizeEntry>()
  private loginStatePollingTimer: ReturnType<typeof setInterval> | undefined

  constructor(private readonly deps: WebOauthAuthorizeDeps) {
    this.initialListener()
  }

  authorize = async (
    oauthName: string,
    netdisk: boolean,
    callbacks?: AuthorizeCallbacks,
  ) => {
    const reserved = takeReservedOauthPopup()
    const targetWindow = (
      reserved !== undefined ? reserved : this.deps.openWindow?.()
    ) as AuthorizeWindow | null
    if (!targetWindow) {
      await callbacks?.failed?.()
      return
    }
    const customToken = getUuid()
    let settled = false
    const fail = async () => {
      if (settled || !this.authorizeMap.has(customToken)) {
        return
      }
      settled = true
      const entry = this.authorizeMap.get(customToken)
      this.authorizeMap.delete(customToken)
      entry?.stopWatch?.()
      await entry?.failedCallback?.()
    }
    const stopWatch = watchOauthPopupClosed(targetWindow, () => {
      void fail()
    })
    this.authorizeMap.set(customToken, {
      authorizeWindow: targetWindow,
      successCallback: callbacks?.success,
      failedCallback: callbacks?.failed,
      stopWatch,
      netdisk,
      oauthName,
    })
    let parametersReady = false
    try {
      const url = await createAuthorizeRedirectUrl(this.deps.apiClient, {
        provider: oauthName,
        customToken,
        netdisk,
        message: true,
        picker: netdisk && oauthName.toLowerCase() === 'google',
        ...(netdisk ? { localNetdisk: true } : {}),
      })
      parametersReady = true
      if (settled || targetWindow.closed) {
        await fail()
        return
      }
      targetWindow.location.href = url
      targetWindow.customToken = customToken
      this.startLoginStatePolling()
    } catch (error) {
      if (!parametersReady) {
        stopWatch()
        this.authorizeMap.delete(customToken)
        this.closeAuthorizeWindow(targetWindow)
      }
      throw error
    }
  }

  private initialListener = () => {
    if (typeof window === 'undefined') {
      return
    }
    window.addEventListener('message', async (event) => {
      const message = event.data
      const channelId = message?.channelId
      if (message?.type === 'login-success') {
        const loginObj = this.authorizeMap.get(channelId)
        if (loginObj) {
          if (loginObj.netdisk) {
            const oauth = message.oauth as Oauth | undefined
            const saved = oauth
              ? await rememberNetdiskOauth({
                  ...oauth,
                  platformName: oauth.platformName || loginObj.oauthName,
                  scopeType: 'netdisk',
                })
              : false
            if (!saved) {
              return
            }
            loginObj.stopWatch?.()
            this.authorizeMap.delete(channelId)
            event.source?.postMessage(
              { type: 'finish', channelId },
              { targetOrigin: event.origin },
            )
            this.closeAuthorizeWindow(loginObj.authorizeWindow)
            if (loginObj.successCallback) {
              await loginObj.successCallback()
            }
            return
          }
          const user = message.user as User
          if (user) {
            await this.deps.account.saveUser(user)
            loginObj.stopWatch?.()
            this.authorizeMap.delete(channelId)
            event.source?.postMessage(
              { type: 'finish', channelId },
              { targetOrigin: event.origin },
            )
            this.closeAuthorizeWindow(loginObj.authorizeWindow)
            if (loginObj.successCallback) {
              await loginObj.successCallback()
            }
            if (window.opener) {
              window.opener.postMessage(
                {
                  type: 'login-success',
                  channelId: PublicChannelId,
                  accessToken: user.accessToken,
                },
                '*',
              )
            }
            this.deps.events.emit(UserEventNames.LoginSuccessfully, user)
          }
        } else if (channelId === PublicChannelId) {
          const accessToken = message.accessToken as string | undefined
          if (accessToken) {
            if (!isLoggedIn()) {
              const remoteUser = await this.deps.account.fetchUser(accessToken, 'accessToken')
              if (remoteUser) {
                await this.deps.account.saveUser(remoteUser, false)
                this.deps.events.emit(UserEventNames.LoginSuccessfully, remoteUser)
              }
            }
          }
        }
      } else if (message?.type === 'join-members-success') {
        await this.deps.account.refreshUser(true)
        this.deps.events.emit(UserEventNames.JoinMemberSuccessfully)
      }
    })
  }

  private closeAuthorizeWindow = (target?: Window | null) => {
    if (this.deps.closeWindow) {
      this.deps.closeWindow(target ?? null)
      return
    }
    target?.close()
  }

  private startLoginStatePolling = () => {
    if (this.loginStatePollingTimer || typeof window === 'undefined') {
      return
    }
    this.loginStatePollingTimer = setInterval(() => {
      if (this.authorizeMap.size === 0) {
        return
      }
      for (const [channelId, loginObj] of this.authorizeMap.entries()) {
        loginObj.authorizeWindow?.postMessage({ channelId, type: 'request-login-state' }, '*')
      }
    }, 200)
  }
}
