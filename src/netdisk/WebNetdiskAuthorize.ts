import { getUuid } from '@foxycape/core/kernal/common/uuid'
import type { IApiClient } from '@/api/IApiClient'
import type { Oauth } from '@/user/types'
import type { INetdiskCredentials } from './INetdiskCredentials'
import { createAuthorizeRedirectUrl } from './authorizeRedirect'
import { takeReservedOauthPopup, watchOauthPopupClosed } from './oauthPopup'
import type { INetdiskAuthorize, NetdiskAuthorizeCallbacks } from './INetdiskAuthorize'

type AuthorizeWindow = Window & {
  customToken?: string
}

type AuthorizeEntry = {
  authorizeWindow: AuthorizeWindow
  successCallback?: () => Promise<void>
  failedCallback?: () => Promise<void>
  stopWatch?: () => void
  platform: string
}

export type WebNetdiskAuthorizeDeps = {
  apiClient: IApiClient
  credentials: INetdiskCredentials
  openWindow?: () => Window | null
  /** Hosts whose script `close()` does not destroy the native popup. */
  closeWindow?: (target: Window | null) => void
}

export class WebNetdiskAuthorize implements INetdiskAuthorize {
  private readonly authorizeMap = new Map<string, AuthorizeEntry>()
  private statePollingTimer: ReturnType<typeof setInterval> | undefined

  constructor(private readonly deps: WebNetdiskAuthorizeDeps) {
    this.initialListener()
  }

  authorize = async (platform: string, callbacks?: NetdiskAuthorizeCallbacks) => {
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
      platform,
    })
    let parametersReady = false
    try {
      const url = await createAuthorizeRedirectUrl(this.deps.apiClient, {
        provider: platform,
        customToken,
        netdisk: true,
        localNetdisk: true,
        message: true,
        picker: platform.toLowerCase() === 'google',
      })
      parametersReady = true
      if (settled || targetWindow.closed) {
        await fail()
        return
      }
      targetWindow.location.href = url
      targetWindow.customToken = customToken
      this.startStatePolling()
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
      if (message?.type !== 'login-success') {
        return
      }
      const entry = this.authorizeMap.get(message.channelId)
      if (!entry) {
        return
      }
      const oauth = message.oauth as Oauth | undefined
      const saved = oauth
        ? await this.deps.credentials.remember({
            ...oauth,
            platformName: oauth.platformName || entry.platform,
            scopeType: 'netdisk',
          })
        : false
      if (!saved) {
        return
      }
      entry.stopWatch?.()
      this.authorizeMap.delete(message.channelId)
      event.source?.postMessage({ type: 'finish', channelId: message.channelId }, { targetOrigin: event.origin })
      this.closeAuthorizeWindow(entry.authorizeWindow)
      await entry.successCallback?.()
    })
  }

  private closeAuthorizeWindow = (target?: Window | null) => {
    if (this.deps.closeWindow) {
      this.deps.closeWindow(target ?? null)
      return
    }
    target?.close()
  }

  private startStatePolling = () => {
    if (this.statePollingTimer || typeof window === 'undefined') {
      return
    }
    this.statePollingTimer = setInterval(() => {
      if (this.authorizeMap.size === 0) {
        return
      }
      for (const [channelId, entry] of this.authorizeMap.entries()) {
        entry.authorizeWindow?.postMessage({ channelId, type: 'request-login-state' }, '*')
      }
    }, 200)
  }
}
