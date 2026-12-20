import { combineUrlSegments } from '@foxycape/core/kernal/common/url'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import type { IApiClient } from '@/api/IApiClient'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import { createAuthorizeRedirectUrl } from '@/netdisk/authorizeRedirect'
import type { INetdiskAuthorize, NetdiskAuthorizeCallbacks } from '@/netdisk/INetdiskAuthorize'
import { callHarmony, onHarmonyEvent } from './HarmonyBridge'

export type HarmonyNetdiskAuthorizeDeps = {
  apiClient: IApiClient
  credentials: INetdiskCredentials
}

const readUrl = (payload: unknown) => {
  if (!payload || typeof payload !== 'object' || !('url' in payload)) {
    return ''
  }
  const url = (payload as { url?: unknown }).url
  return typeof url === 'string' ? url : ''
}

/** Opens netdisk consent in a second Web, then polls the server for the handoff. */
export class HarmonyNetdiskAuthorize implements INetdiskAuthorize {
  private customToken?: string
  private oauthName?: string
  private pendingCallbacks?: NetdiskAuthorizeCallbacks
  private checkTimer?: ReturnType<typeof setTimeout>
  private stopEvents?: () => void

  constructor(private readonly deps: HarmonyNetdiskAuthorizeDeps) {}

  authorize = (platform: string, callbacks?: NetdiskAuthorizeCallbacks) => this.openConsent(platform, callbacks)

  private openConsent = async (platform: string, callbacks?: NetdiskAuthorizeCallbacks) => {
    this.customToken = undefined
    await this.resetBrowser()
    this.oauthName = platform
    this.pendingCallbacks = callbacks
    this.customToken = getUuid()
    this.stopEvents = onHarmonyEvent((event, payload) => {
      this.onShellEvent(event, payload)
    })
    try {
      const url = await createAuthorizeRedirectUrl(this.deps.apiClient, {
        provider: platform,
        customToken: this.customToken,
        netdisk: true,
        localNetdisk: true,
        picker: platform.toLowerCase() === 'google',
      })
      await callHarmony('openOauth', { url, oauth: true })
      this.scheduleCheck()
    } catch {
      this.customToken = undefined
      await this.resetBrowser()
      await callbacks?.failed?.()
    }
  }

  private onShellEvent = (event: string, payload: unknown) => {
    if (!this.customToken) {
      return
    }
    if (event === 'resume') {
      void this.checkAuthorize(false)
      return
    }
    if (event === 'oauthClosed') {
      void this.checkAuthorize(true)
      return
    }
    if (event === 'oauthNavigated' && this.isCallback(readUrl(payload))) {
      void this.checkAuthorize(false)
    }
  }

  private isCallback = (url: string) => {
    if (!url) {
      return false
    }
    const endpoint = this.deps.apiClient.apiSettings.endPoint
    return (
      url.startsWith(combineUrlSegments(endpoint, '/reader/passport/signincallback')) ||
      url.startsWith(combineUrlSegments(endpoint, '/signin-'))
    )
  }

  private scheduleCheck = () => {
    if (this.checkTimer || !this.customToken) {
      return
    }
    this.checkTimer = setTimeout(() => {
      this.checkTimer = undefined
      void this.checkAuthorize()
    }, 2000)
  }

  private checkAuthorize = async (stopTimer = false) => {
    if (this.checkTimer) {
      clearTimeout(this.checkTimer)
      this.checkTimer = undefined
    }
    if (!this.customToken) {
      await this.resetBrowser()
      return
    }
    try {
      const saved = await this.deps.credentials.takeHandoff(this.customToken, this.oauthName ?? '')
      if (saved) {
        this.customToken = undefined
        await this.pendingCallbacks?.success?.()
        await this.resetBrowser()
        return
      }
    } catch {
      if (!this.customToken) {
        return
      }
    }
    if (!this.customToken) {
      return
    }
    if (!stopTimer) {
      this.scheduleCheck()
      return
    }
    this.customToken = undefined
    await this.pendingCallbacks?.failed?.()
    await this.resetBrowser()
  }

  private resetBrowser = async () => {
    if (this.customToken) {
      return
    }
    this.pendingCallbacks = undefined
    this.stopEvents?.()
    this.stopEvents = undefined
    if (this.checkTimer) {
      clearTimeout(this.checkTimer)
      this.checkTimer = undefined
    }
    await callHarmony('closeOauth').catch(() => undefined)
  }
}
