import { combineUrlSegments } from '@foxycape/core/kernal/common/url'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import type { IEventEmitter } from '@foxycape/core/kernal'
import type { IApiClient } from '@/api/IApiClient'
import type { IAccount, AuthorizeCallbacks } from '@/account'
import { createAuthorizeRedirectUrl } from '@/account/authorizeRedirect'
import type { IOauthAuthorize } from '@/account/WebOauthAuthorize'
import { UserEventNames } from '@/user/UserEventNames'
import { callHarmony, onHarmonyEvent } from './HarmonyBridge'

export type HarmonyOauthAuthorizeDeps = {
  apiClient: IApiClient
  account: IAccount
  events: IEventEmitter
}

const readUrl = (payload: unknown) => {
  if (!payload || typeof payload !== 'object' || !('url' in payload)) {
    return ''
  }
  const url = (payload as { url?: unknown }).url
  return typeof url === 'string' ? url : ''
}

/** Opens account consent in a second Web, then polls the server for the signed-in user. */
export class HarmonyOauthAuthorize implements IOauthAuthorize {
  private customToken?: string
  private pendingCallbacks?: AuthorizeCallbacks
  private checkTimer?: ReturnType<typeof setTimeout>
  private stopEvents?: () => void

  constructor(private readonly deps: HarmonyOauthAuthorizeDeps) {}

  authorize = (oauthName: string, callbacks?: AuthorizeCallbacks) => this.openConsent(oauthName, callbacks)

  private openConsent = async (oauthName: string, callbacks?: AuthorizeCallbacks) => {
    this.customToken = undefined
    await this.resetBrowser()
    this.pendingCallbacks = callbacks
    this.customToken = getUuid()
    this.stopEvents = onHarmonyEvent((event, payload) => {
      this.onShellEvent(event, payload)
    })
    try {
      const url = await createAuthorizeRedirectUrl(this.deps.apiClient, {
        provider: oauthName,
        customToken: this.customToken,
        netdisk: false,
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
      const user = await this.deps.account.fetchUser(this.customToken, 'disposableToken')
      if (user) {
        this.customToken = undefined
        await this.deps.account.saveUser(user)
        this.deps.events.emit(UserEventNames.LoginSuccessfully, user)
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
