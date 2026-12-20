import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { InAppBrowser } from '@capacitor/inappbrowser'
import { SocialLogin } from '@capgo/capacitor-social-login'
import { combineUrlSegments } from '@foxycape/core/kernal/common/url'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { KeepcapeCapacitor } from 'keepcape-plugin'
import type { IAccount, AuthorizeCallbacks } from '@/account'
import { createAuthorizeRedirectUrl } from '@/account/authorizeRedirect'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IDevice } from '@foxycape/core/kernal'
import type { IOauthAuthorize } from '@/account/WebOauthAuthorize'
import { asApiResult } from '@/api'
import type { IApiClient } from '@/api/IApiClient'
import type { INotifier } from '@foxycape/core/kernal'
import { UserEventNames } from '@/user/UserEventNames'
import type { IEventEmitter } from '@foxycape/core/kernal'
import type { Oauth, User } from '@/user/types'
import { parseUser } from '@/user/userQueries'
import { describeGoogleDriveFiles, supportedGoogleDriveMimeTypes } from '@/bookshelf/google-drive/googleDrive'
import { GoogleDriveAuthError } from '@/bookshelf/google-drive/googleDriveAuth'
import { GOOGLE_DRIVE_PICKER_URL, splitGoogleDrivePickedIds } from '@/bookshelf/google-drive/googleDriveCallback'
import { pickGoogleDriveInSystemBrowser } from './GoogleDriveSystemPicker'
import { ensureGoogleSocialLogin, resetGoogleSocialLogin } from './googleSocialLogin'
import { NativeUrlOpener } from './NativeUrlOpener'

export type NativeOauthSettings = {
  weiXinAppId?: string
  weixinUniversalLink?: string
  googleWebClientId?: string
  googleIOSClientId?: string
  googleIOSServerClientId?: string
  appleClientId?: string
  appleRedirectUrl?: string
}

const readSocialResultField = (payload: unknown, field: 'idToken' | 'serverAuthCode' | 'pickedFileIds') => {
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

export type NativeOauthAuthorizeDeps = {
  apiClient: IApiClient
  account: IAccount
  events: IEventEmitter
  credentials: INetdiskCredentials
  httpClient: IHttpClient
  device: IDevice
  notifier?: INotifier
  settings: NativeOauthSettings
  registerDevice?: () => Promise<void>
}

const isNativeGoogleUnavailable = (error: unknown) => {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
  return /client id is not set|cannot use offline|provider is disabled|not implemented/i.test(message)
}

export class NativeOauthAuthorize implements IOauthAuthorize {
  private readonly urlOpener = new NativeUrlOpener()
  private customToken?: string
  private pendingCallbacks?: AuthorizeCallbacks
  private checkTimer?: ReturnType<typeof setTimeout>
  private listeners: Array<{ remove: () => Promise<void> }> = []

  constructor(private readonly deps: NativeOauthAuthorizeDeps) {}

  authorize = async (oauthName: string, callbacks?: AuthorizeCallbacks) => {
    try {
      if (oauthName === 'Weixin') {
        const token = await this.loginWeChat()
        await this.registerOauthUser(token, 'weixin', callbacks)
        return
      }
      if (oauthName === 'Google') {
        const result = await this.socialLogin({
          provider: 'google',
          options: { scopes: ['email', 'profile'] },
        })
        const token = readSocialResultField(result, 'idToken')
        if (token) {
          await this.registerOauthUser(token, 'google', callbacks)
        }
        return
      }
      if (oauthName === 'Apple') {
        if (Capacitor.getPlatform() !== 'ios') {
          await this.authorizeInBrowser('Apple', callbacks)
          return
        }
        const result = await this.socialLogin({
          provider: 'apple',
          options: { scopes: ['email', 'name'] },
        })
        const token = readSocialResultField(result, 'idToken')
        if (token) {
          await this.registerOauthUser(token, 'apple', callbacks)
        }
        return
      }
      await this.authorizeInBrowser(oauthName, callbacks)
    } catch {
      await callbacks?.failed?.()
    }
  }

  private loginWeChat = async () => {
    const result = await KeepcapeCapacitor.loginWeChat({
      appId: this.deps.settings.weiXinAppId ?? '',
      weixinUniversalLink: this.deps.settings.weixinUniversalLink ?? '',
    })
    return result.value
  }

  private socialLogin = async (option: { provider: string; options: Record<string, unknown> }) => {
    await ensureGoogleSocialLogin(this.deps.settings, 'online')
    return SocialLogin.login(option as never)
  }

  /** Opens Google's Drive picker and stores the returned drive.file grant. */
  pickGoogleDriveFiles = async () => {
    const mimeTypes = supportedGoogleDriveMimeTypes()
    const picked =
      Capacitor.getPlatform() === 'android'
        ? await this.pickGoogleDriveOnAndroid(mimeTypes)
        : await pickGoogleDriveInSystemBrowser({
            clientId: this.deps.settings.googleWebClientId ?? '',
            mimeTypes,
          })
    if (!picked?.code) {
      return null
    }
    const redirectUri = Capacitor.getPlatform() === 'ios' ? GOOGLE_DRIVE_PICKER_URL : undefined
    const saved = await this.registerDriveGrant(picked.code, false, redirectUri)
    if (!saved) {
      throw new GoogleDriveAuthError()
    }
    if (picked.ids.length === 0) {
      return []
    }
    return describeGoogleDriveFiles(picked.ids)
  }

  private pickGoogleDriveOnAndroid = async (mimeTypes: string) => {
    try {
      await ensureGoogleSocialLogin(this.deps.settings, 'offline')
    } catch (error) {
      if (isNativeGoogleUnavailable(error)) {
        return null
      }
      throw error
    }
    try {
      const result = await SocialLogin.login({
        provider: 'google',
        options: {
          scopes: ['https://www.googleapis.com/auth/drive.file'],
          forceRefreshToken: true,
          picker: true,
          mimeTypes,
        },
      } as never)
      const code = readSocialResultField(result, 'serverAuthCode') ?? ''
      if (!code) {
        return null
      }
      return {
        code,
        ids: splitGoogleDrivePickedIds(readSocialResultField(result, 'pickedFileIds') ?? ''),
      }
    } catch (error) {
      const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
      if (isNativeGoogleUnavailable(error) || /cancel/i.test(message)) {
        return null
      }
      throw error
    } finally {
      await ensureGoogleSocialLogin(this.deps.settings, 'online').catch(() => {
        resetGoogleSocialLogin()
      })
    }
  }

  private registerOauthUser = async (
    accessToken: string,
    platform: string,
    callbacks?: AuthorizeCallbacks,
  ) => {
    await this.deps.registerDevice?.()
    const result = asApiResult<User>(
      await this.deps.apiClient.post('/reader/passport/authorize', {
        dataJson: JSON.stringify({
          grant: 'oauth',
          oauth: {
            platform,
            accessToken,
          },
        }),
      }),
    )
    if (result?.success && result.data) {
      const user = parseUser(result.data) ?? result.data
      await this.deps.account.saveUser(user)
      this.deps.events.emit(UserEventNames.LoginSuccessfully, user)
      await callbacks?.success?.()
      return true
    }
    this.deps.notifier?.error('Login failed, please try again.')
    await callbacks?.failed?.()
    return false
  }

  /** The Drive picker returns a server auth code that is stored as a device netdisk grant. */
  private registerDriveGrant = async (accessToken: string, notifyOnFailure: boolean, redirectUri?: string) => {
    await this.deps.registerDevice?.()
    const result = asApiResult<Oauth>(
      await this.deps.apiClient.post('/reader/passport/authorize', {
        dataJson: JSON.stringify({
          grant: 'netdisk',
          netdisk: {
            platform: 'google',
            accessToken,
            ...(redirectUri ? { redirectUri } : {}),
          },
        }),
      }),
    )
    if (result?.success && result.data) {
      return this.deps.credentials.remember({
        ...result.data,
        platformName: result.data.platformName || 'google',
        scopeType: 'netdisk',
      })
    }
    if (notifyOnFailure) {
      this.deps.notifier?.error(
        result?.description || result?.message || 'Could not authorize Google Drive. Try again.',
      )
    }
    return false
  }

  private authorizeInBrowser = async (oauthName: string, callbacks?: AuthorizeCallbacks) => {
    await this.resetBrowser()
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
      netdisk: false,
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
    const user = await this.deps.account.fetchUser(this.customToken!, 'disposableToken')
    if (user) {
      this.customToken = undefined
      await this.deps.account.saveUser(user)
      this.deps.events.emit(UserEventNames.LoginSuccessfully, user)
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
