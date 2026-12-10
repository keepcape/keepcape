import { App as CapacitorApp } from '@capacitor/app'
import { InAppBrowser } from '@capacitor/inappbrowser'
import { SocialLogin } from '@capgo/capacitor-social-login'
import { combineUrlSegments } from '@foxycape/core/kernal/common/url'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { asApiResult } from '@/api'
import type { IApiClient } from '@/api/IApiClient'
import type { INotifier } from '@foxycape/core/kernal'
import { rememberNetdiskOauth, takeNetdiskHandoff } from '@/netdisk/netdiskCredentials'
import { createAuthorizeRedirectUrl } from '@/netdisk/authorizeRedirect'
import type { INetdiskAuthorize, NetdiskAuthorizeCallbacks } from '@/netdisk/INetdiskAuthorize'
import type { Oauth } from '@/user/types'
import type { NativeOauthSettings } from './NativeOauthAuthorize'
import { ensureGoogleSocialLogin, resetGoogleSocialLogin } from './googleSocialLogin'
import { NativeUrlOpener } from './NativeUrlOpener'

const GOOGLE_DRIVE_SCOPES = [
  'email',
  'profile',
  'openid',
  'https://www.googleapis.com/auth/drive.file',
]

const readSocialResultField = (payload: unknown, field: 'serverAuthCode') => {
  if (!payload || typeof payload !== 'object' || !('result' in payload)) {
    return undefined
  }
  const inner = (payload as { result?: unknown }).result
  if (!inner || typeof inner !== 'object' || !(field in inner)) {
    return undefined
  }
  const token = (inner as Record<string, unknown>)[field]
  return typeof token === 'string' && token ? token : undefined
}

const isNativeGoogleUnavailable = (error: unknown) => {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
  return /client id is not set|cannot use offline|provider is disabled|not implemented/i.test(message)
}

export type NativeNetdiskAuthorizeDeps = {
  apiClient: IApiClient
  notifier?: INotifier
  settings: NativeOauthSettings
  registerDevice?: () => Promise<void>
}

type GoogleDriveNativeResult = 'authorized' | 'cancelled' | 'unavailable' | 'failed'

export class NativeNetdiskAuthorize implements INetdiskAuthorize {
  private readonly urlOpener = new NativeUrlOpener()
  private customToken?: string
  private oauthName?: string
  private pendingCallbacks?: NetdiskAuthorizeCallbacks
  private checkTimer?: ReturnType<typeof setTimeout>
  private listeners: Array<{ remove: () => Promise<void> }> = []

  constructor(private readonly deps: NativeNetdiskAuthorizeDeps) {}

  authorize = async (platform: string, callbacks?: NetdiskAuthorizeCallbacks) => {
    if (platform === 'Google') {
      const native = await this.authorizeGoogleDriveNative(callbacks)
      if (native === 'unavailable') {
        await this.authorizeInBrowser(platform, callbacks)
        return
      }
      if (native === 'cancelled') {
        await callbacks?.failed?.()
      }
      return
    }
    await this.authorizeInBrowser(platform, callbacks)
  }

  private authorizeGoogleDriveNative = async (
    callbacks?: NetdiskAuthorizeCallbacks,
  ): Promise<GoogleDriveNativeResult> => {
    try {
      await ensureGoogleSocialLogin(this.deps.settings, 'offline')
    } catch (error) {
      if (isNativeGoogleUnavailable(error)) {
        return 'unavailable'
      }
      return 'cancelled'
    }
    try {
      const result = await SocialLogin.login({
        provider: 'google',
        options: {
          scopes: GOOGLE_DRIVE_SCOPES,
          forceRefreshToken: true,
        },
      })
      const code = readSocialResultField(result, 'serverAuthCode')
      if (!code) {
        return 'cancelled'
      }
      const registered = await this.registerNetdiskGrant(code, 'google', callbacks)
      return registered ? 'authorized' : 'failed'
    } catch (error) {
      if (isNativeGoogleUnavailable(error)) {
        return 'unavailable'
      }
      return 'cancelled'
    } finally {
      await ensureGoogleSocialLogin(this.deps.settings, 'online').catch(() => {
        resetGoogleSocialLogin()
      })
    }
  }

  private registerNetdiskGrant = async (
    accessToken: string,
    platform: string,
    callbacks?: NetdiskAuthorizeCallbacks,
    notifyOnFailure = true,
  ) => {
    await this.deps.registerDevice?.()
    const result = asApiResult<Oauth>(
      await this.deps.apiClient.post('/reader/passport/authorize', {
        dataJson: JSON.stringify({
          grant: 'netdisk',
          netdisk: {
            platform,
            accessToken,
          },
        }),
      }),
    )
    if (result?.success && result.data) {
      const oauth = result.data
      const saved = await rememberNetdiskOauth({
        ...oauth,
        platformName: oauth.platformName || platform,
        scopeType: 'netdisk',
      })
      if (!saved) {
        if (notifyOnFailure) {
          this.deps.notifier?.error('Could not authorize Google Drive. Try again.')
        }
        await callbacks?.failed?.()
        return false
      }
      await callbacks?.success?.()
      return true
    }
    if (notifyOnFailure) {
      this.deps.notifier?.error(
        result?.description || result?.message || 'Could not authorize Google Drive. Try again.',
      )
    }
    await callbacks?.failed?.()
    return false
  }

  private authorizeInBrowser = async (oauthName: string, callbacks?: NetdiskAuthorizeCallbacks) => {
    await this.resetBrowser()
    this.oauthName = oauthName
    this.pendingCallbacks = callbacks
    this.customToken = getUuid()
    this.listeners.push(
      await CapacitorApp.addListener('resume', async () => {
        if (!isNullOrWhiteSpace(this.customToken)) {
          await this.checkAuthorize(false)
        }
      }),
    )
    this.listeners.push(
      await InAppBrowser.addListener('browserClosed', async () => {
        if (!isNullOrWhiteSpace(this.customToken)) {
          await this.checkAuthorize(true)
        }
      }),
    )
    this.listeners.push(
      await InAppBrowser.addListener('browserPageNavigationCompleted', async (data) => {
        const endpoint = this.deps.apiClient.apiSettings.endPoint
        if (
          !isNullOrWhiteSpace(this.customToken) &&
          (data.url?.startsWith(combineUrlSegments(endpoint, '/reader/passport/signincallback')) ||
            data.url?.startsWith(combineUrlSegments(endpoint, '/signin-')))
        ) {
          await this.checkAuthorize()
        }
      }),
    )
    const url = await createAuthorizeRedirectUrl(this.deps.apiClient, {
      provider: oauthName,
      customToken: this.customToken,
      netdisk: true,
      localNetdisk: true,
      picker: oauthName.toLowerCase() === 'google',
    })
    await this.urlOpener.openUrl(url)
    this.scheduleCheck()
  }

  private scheduleCheck = () => {
    if (this.checkTimer || isNullOrWhiteSpace(this.customToken)) {
      return
    }
    this.checkTimer = setTimeout(async () => {
      this.checkTimer = undefined
      await this.checkAuthorize()
    }, 2000)
  }

  private checkAuthorize = async (stopTimer = false) => {
    if (this.checkTimer) {
      clearTimeout(this.checkTimer)
      this.checkTimer = undefined
    }
    if (isNullOrWhiteSpace(this.customToken)) {
      await this.resetBrowser()
      return
    }
    const saved = await takeNetdiskHandoff(this.deps.apiClient, this.customToken!, this.oauthName ?? '')
    if (saved) {
      this.customToken = undefined
      await this.pendingCallbacks?.success?.()
      await this.resetBrowser()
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
    if (!isNullOrWhiteSpace(this.customToken)) {
      return
    }
    this.pendingCallbacks = undefined
    await InAppBrowser.close().catch(() => undefined)
    await Promise.all(this.listeners.map((item) => item.remove().catch(() => undefined)))
    this.listeners = []
  }
}
