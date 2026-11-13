import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { InAppBrowser } from '@capacitor/inappbrowser'
import { SocialLogin } from '@capgo/capacitor-social-login'
import { combineUrlSegments, stringifyParamters } from '@foxycape/core/kernal/common/url'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { KeepcapeCapacitor } from 'keepcape-plugin'
import type { IAccount, AuthorizeCallbacks } from '@/account'
import { asApiResult, parseUser } from '@/account/apiResult'
import { rememberNetdiskOauth, takeNetdiskHandoff } from '@/account/netdiskCredentials'
import type { IOauthAuthorize } from '@/account/WebOauthAuthorize'
import type { IApiClient } from '@/network/IApiClient'
import type { INotifier } from '@foxycape/core/kernal'
import { UserEventNames } from '@/user/UserEventNames'
import type { IEventEmitter } from '@foxycape/core/kernal'
import type { Oauth, User } from '@/user/types'
import { describeGoogleDriveFiles, supportedGoogleDriveMimeTypes } from '@/bookshelf/google-drive/googleDrive'
import { GoogleDriveAuthError } from '@/bookshelf/google-drive/googleDriveAuth'
import { GOOGLE_DRIVE_PICKER_URL, splitGoogleDrivePickedIds } from '@/bookshelf/google-drive/googleDriveCallback'
import { pickGoogleDriveInSystemBrowser } from './GoogleDriveSystemPicker'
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

const GOOGLE_DRIVE_SCOPES = [
  'email',
  'profile',
  'openid',
  'https://www.googleapis.com/auth/drive.file',
]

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

const isUserCancelled = (error: unknown) => {
  if (!error || typeof error !== 'object') {
    return false
  }
  if ('code' in error && error.code === 'USER_CANCELLED') {
    return true
  }
  const message = 'message' in error ? String(error.message) : ''
  return /cancell?ed|popup closed|access_denied/i.test(message)
}

export type NativeOauthAuthorizeDeps = {
  apiClient: IApiClient
  account: IAccount
  events: IEventEmitter
  notifier?: INotifier
  settings: NativeOauthSettings
  registerDevice?: () => Promise<void>
}

type GoogleDriveNativeResult = 'authorized' | 'cancelled' | 'unavailable' | 'failed'
type GoogleLoginMode = 'online' | 'offline'

const isNativeGoogleUnavailable = (error: unknown) => {
  const message = error && typeof error === 'object' && 'message' in error ? String(error.message) : ''
  return /client id is not set|cannot use offline|provider is disabled|not implemented/i.test(message)
}

export class NativeOauthAuthorize implements IOauthAuthorize {
  private readonly urlOpener = new NativeUrlOpener()
  private isSocialLoginReady = false
  private googleLoginMode?: GoogleLoginMode
  private customToken?: string
  private oauthName?: string
  private netdisk = false
  private pendingCallbacks?: AuthorizeCallbacks
  private checkTimer?: ReturnType<typeof setTimeout>
  private listeners: Array<{ remove: () => Promise<void> }> = []

  constructor(private readonly deps: NativeOauthAuthorizeDeps) {}

  authorize = async (oauthName: string, netdisk: boolean, callbacks?: AuthorizeCallbacks) => {
    if (netdisk && oauthName === 'Google') {
      const native = await this.authorizeGoogleDriveNative(callbacks)
      if (native === 'unavailable') {
        await this.authorizeInBrowser(oauthName, true, callbacks)
        return
      }
      if (native === 'cancelled') {
        await callbacks?.failed?.()
      }
      return
    }
    // Other netdisk consent stays in the in-app WebView.
    if (netdisk) {
      await this.authorizeInBrowser(oauthName, true, callbacks)
      return
    }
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
          await this.authorizeInBrowser('Apple', false, callbacks)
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
      await this.authorizeInBrowser(oauthName, false, callbacks)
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
    await this.initSocialLogin('online')
    return SocialLogin.login(option as never)
  }

  /** Offline mode returns a server auth code. Account login stays on the online id token. */
  private authorizeGoogleDriveNative = async (
    callbacks?: AuthorizeCallbacks,
  ): Promise<GoogleDriveNativeResult> => {
    try {
      await this.initSocialLogin('offline')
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
      const registered = await this.registerOauthUser(code, 'google', callbacks, true)
      return registered ? 'authorized' : 'failed'
    } catch (error) {
      if (isNativeGoogleUnavailable(error)) {
        return 'unavailable'
      }
      return 'cancelled'
    } finally {
      await this.initSocialLogin('online').catch(() => {
        this.isSocialLoginReady = false
        this.googleLoginMode = undefined
      })
    }
  }

  private initSocialLogin = async (mode: GoogleLoginMode) => {
    if (this.isSocialLoginReady && this.googleLoginMode === mode) {
      return
    }
    const isIos = Capacitor.getPlatform() === 'ios'
    const webClientId = this.deps.settings.googleWebClientId ?? ''
    await SocialLogin.initialize({
      apple: {
        clientId: this.deps.settings.appleClientId ?? '',
        redirectUrl: isIos ? '' : (this.deps.settings.appleRedirectUrl ?? ''),
      },
      google: {
        webClientId,
        iOSClientId: this.deps.settings.googleIOSClientId ?? '',
        iOSServerClientId: this.deps.settings.googleIOSServerClientId?.trim() || webClientId,
        mode,
      },
    })
    this.googleLoginMode = mode
    this.isSocialLoginReady = true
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
    const saved = await this.registerOauthUser(picked.code, 'google', undefined, true, false, redirectUri)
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
      await this.initSocialLogin('offline')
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
      await this.initSocialLogin('online').catch(() => {
        this.isSocialLoginReady = false
        this.googleLoginMode = undefined
      })
    }
  }

  private registerOauthUser = async (
    accessToken: string,
    platform: string,
    callbacks?: AuthorizeCallbacks,
    isNetdisk = false,
    notifyOnFailure = true,
    redirectUri?: string,
  ) => {
    await this.deps.registerDevice?.()
    const parameters = await this.deps.apiClient.sign({
      accessToken,
      platform,
      ...(isNetdisk ? { isNetdisk: true, localNetdisk: true } : {}),
      ...(redirectUri ? { redirectUri } : {}),
    })
    const result = asApiResult<User>(
      await this.deps.apiClient.post('/reader/passport/RegistOauthUser', parameters),
    )
    if (result?.success && result.data) {
      if (isNetdisk) {
        const oauth = result.data as Oauth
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
      const user = parseUser(result.data) ?? result.data
      await this.deps.account.saveUser(user)
      this.deps.events.emit(UserEventNames.LoginSuccessfully, user)
      await callbacks?.success?.()
      return true
    }
    if (notifyOnFailure) {
      this.deps.notifier?.error(
        isNetdisk
          ? result?.description || result?.message || 'Could not authorize Google Drive. Try again.'
          : 'Login failed, please try again.',
      )
    }
    await callbacks?.failed?.()
    return false
  }

  private authorizeInBrowser = async (
    oauthName: string,
    netdisk: boolean,
    callbacks?: AuthorizeCallbacks,
  ) => {
    await this.resetBrowser()
    this.oauthName = oauthName
    this.netdisk = netdisk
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
    const parameters = await this.deps.apiClient.sign({
      provider: oauthName,
      customToken: this.customToken,
      netdisk,
      picker: netdisk && oauthName.toLowerCase() === 'google',
      ...(netdisk ? { localNetdisk: true } : {}),
    })
    const url = `${combineUrlSegments(
      this.deps.apiClient.apiSettings.endPoint,
      '/reader/passport/signin',
    )}?${stringifyParamters(parameters)}`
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
    if (this.netdisk) {
      const saved = await takeNetdiskHandoff(
        this.deps.apiClient,
        this.customToken!,
        this.oauthName ?? '',
      )
      if (saved) {
        this.customToken = undefined
        await this.pendingCallbacks?.success?.()
        await this.resetBrowser()
        return
      }
    } else {
      const user = await this.deps.account.fetchUser(this.customToken!, 'disposableToken')
      if (user) {
        this.customToken = undefined
        await this.deps.account.saveUser(user)
        this.deps.events.emit(UserEventNames.LoginSuccessfully, user)
        await this.pendingCallbacks?.success?.()
        await this.resetBrowser()
        return
      }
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
