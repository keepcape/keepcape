import type { IEventEmitter, ILocale, INotifier } from '@foxycape/core/kernal'
import type { ICrypto } from '@foxycape/core/kernal/crypto/ICrypto'
import { asApiResult, type ApiResult } from '@/api'
import type { IApiClient } from '@/api/IApiClient'
import { LoginErrorCode, type LoginErrorCodeValue, type User } from '@/user/types'
import { parseUser } from '@/user/userQueries'
import { UserEventNames } from '@/user/UserEventNames'
import type { IAccount } from './IAccount'
import {
  OauthAuthorizeParameters,
  type AuthorizeCallbacks,
  type CloudSyncPrefs,
  type IPassport,
  type LogoutCallbacks,
  type OfficialAuthorizeParameters,
} from './IPassport'
import { SyncState } from './SyncState'
import type { IOauthAuthorize } from './WebOauthAuthorize'

export type WebPassportDeps = {
  apiClient: IApiClient
  account: IAccount
  crypto: ICrypto
  events: IEventEmitter
  locale: ILocale
  notifier?: INotifier
  registerDevice?: () => Promise<void>
  oauthAuthorize: IOauthAuthorize
}

export class WebPassport implements IPassport {
  private readonly syncState: SyncState

  constructor(private readonly deps: WebPassportDeps) {
    this.syncState = new SyncState({
      apiClient: deps.apiClient,
      account: deps.account,
    })
  }

  updateSyncState = (prefs: CloudSyncPrefs) => this.syncState.updateSyncState(prefs)

  login = async (
    parameters: OauthAuthorizeParameters | OfficialAuthorizeParameters,
    callbacks?: AuthorizeCallbacks,
  ) => {
    if (parameters instanceof OauthAuthorizeParameters) {
      await this.deps.oauthAuthorize.authorize(
        parameters.platform,
        parameters.netdisk ?? false,
        callbacks,
      )
      return
    }
    await this.loginOfficial(parameters, callbacks)
  }

  logout = async (callbacks?: LogoutCallbacks) => {
    try {
      await this.deps.apiClient.post('/reader/passport/logout', {}, true)
    } catch {
      // still clear the local session and refresh
    }
    try {
      await this.deps.account.clearUser()
      this.deps.events.emit(UserEventNames.Logout)
      await callbacks?.success?.()
    } catch {
      await callbacks?.failed?.()
    }
    if (typeof window !== 'undefined') {
      window.location.reload()
    }
  }

  private loginOfficial = async (
    parameters: OfficialAuthorizeParameters,
    callbacks?: AuthorizeCallbacks,
  ) => {
    await this.deps.registerDevice?.()
    const isDynamic = parameters.passwordType === 'dynamic'
    const requestPassword = isDynamic
      ? parameters.password
      : await this.deps.crypto.digest(parameters.password ?? parameters.account)
    const result = asApiResult<User>(
      await this.deps.apiClient.post('/reader/passport/authorize', {
        dataJson: JSON.stringify({
          grant: 'email',
          email: {
            account: parameters.account,
            accountType: parameters.accountType,
            password: requestPassword,
            passwordType: parameters.passwordType ?? 'default',
            autoRegistration: parameters.autoRegistration ?? false,
          },
        }),
      }),
    )
    if (result?.success && result.data) {
      const user = parseUser(result.data) ?? (result.data as User)
      await this.deps.account.saveUser(user)
      this.deps.events.emit(UserEventNames.LoginSuccessfully, user)
      await callbacks?.success?.()
      return
    }
    this.notifyLoginError(result)
    await callbacks?.failed?.()
  }

  private notifyLoginError = (result: ApiResult<User> | undefined) => {
    const loginErrorCode = (result?.data as { errorCode?: LoginErrorCodeValue } | undefined)?.errorCode
    const message = result?.message ?? result?.description
    const locale = this.deps.locale
    const notifier = this.deps.notifier
    if (!notifier) {
      return
    }
    if (loginErrorCode === LoginErrorCode.MissingAccount) {
      notifier.error(locale.getText('share_login_missing_account', 'Please enter your account'))
    } else if (loginErrorCode === LoginErrorCode.MissingPassword) {
      notifier.error(locale.getText('share_login_missing_password', 'Please enter your password'))
    } else if (loginErrorCode === LoginErrorCode.ExternalIdTooShort) {
      notifier.error(locale.getText('share_login_execute_failed', 'Operation failed, please try again'))
    } else if (loginErrorCode === LoginErrorCode.InvalidPassword) {
      notifier.error(locale.getText('share_login_invalid_password', 'Invalid password'))
    } else if (loginErrorCode === LoginErrorCode.UserNotFound) {
      notifier.error(locale.getText('share_login_user_not_found', 'Account not found'))
    } else if (loginErrorCode === LoginErrorCode.UserDisabled) {
      notifier.error(locale.getText('share_login_user_disabled', 'Account disabled'))
    } else if (loginErrorCode === LoginErrorCode.NoPassword) {
      notifier.error(locale.getText('share_login_no_password', 'This account has no password. Please sign in with a verification code'))
    } else if (loginErrorCode === LoginErrorCode.WrongPassword) {
      notifier.error(locale.getText('share_login_wrong_password', 'Incorrect password'))
    } else if (loginErrorCode === LoginErrorCode.WrongVerifyCode) {
      notifier.error(locale.getText('share_login_wrong_verify_code', 'Incorrect verification code'))
    } else if (loginErrorCode === LoginErrorCode.InvalidAccountFormat) {
      notifier.error(locale.getText('share_login_invalid_account_format', 'Please enter a valid phone number or email'))
    } else if (loginErrorCode === LoginErrorCode.NoAvailableSms) {
      notifier.error(locale.getText('share_login_no_available_sms', 'No verification code available, please request a new one'))
    } else if (loginErrorCode === LoginErrorCode.SmsExpired) {
      notifier.error(locale.getText('share_login_sms_expired', 'Verification code expired, please request a new one'))
    } else {
      notifier.error(message ?? locale.getText('share_login_failed', 'Login failed, please try again'))
    }
  }
}
