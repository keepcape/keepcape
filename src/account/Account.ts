import { convertToDate } from '@foxycape/core/kernal/common/date'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { getFullUrl, getParameterValue } from '@foxycape/core/kernal/common/url'
import type { IEventEmitter } from '@foxycape/core/kernal'
import { asApiResult } from '@/api'
import { ResponseCode } from '@/api/ApiConstants'
import type { IApiClient } from '@/api/IApiClient'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IdentityTokenType, User } from '@/user/types'
import { parseUser, readJwtUserId } from '@/user/userQueries'
import type { IUserSession } from '@/user/IUserSession'
import { UserEventNames } from '@/user/UserEventNames'
import type { AccountActionResult, IAccount, UserProfilePatch } from './IAccount'

export type AccountDeps = {
  apiClient: IApiClient
  storage: IKVStorage
  events: IEventEmitter
  userSession: IUserSession
}

export class Account implements IAccount {
  private readonly identityKey = 'identity'
  private readonly userTable = 'user'
  private readonly checkPeriod = 10 * 1000
  private refreshTokenTimer: ReturnType<typeof setTimeout> | undefined
  private isStartup = true
  private currentUser: User | undefined
  private hasLoadedUser = false
  private userLoadPromise: Promise<User | undefined> | undefined

  constructor(private readonly deps: AccountDeps) {}

  initialize = async () => {
    await this.getUser()
    this.deps.userSession.setCurrentUser(this.currentUser)
    void this.bootstrapSession()
  }

  private bootstrapSession = async () => {
    await this.refreshUserByQueryAccessToken()
    await this.autoRefreshUser()
  }

  getUser = async () => {
    if (this.hasLoadedUser) {
      return this.currentUser
    }
    this.userLoadPromise ??= this.deps.storage
      .get<User>(this.userTable, this.identityKey)
      .then((user) => {
        if (!this.hasLoadedUser) {
          this.currentUser = user
          this.hasLoadedUser = true
        }
        return this.currentUser
      })
      .finally(() => {
        this.userLoadPromise = undefined
      })
    return this.userLoadPromise
  }

  getOwnerId = async () => (await this.getUser())?.id?.toString()?.trim() ?? ''

  fetchUser = async (identityToken: string, tokenType: IdentityTokenType) => {
    const dataJson = JSON.stringify({
      identityToken,
      tokenType,
      clientDate: new Date(),
    })
    const result = asApiResult<User>(
      await this.deps.apiClient.post('/reader/passport/getuser', { dataJson }, true),
    )
    if (!result?.success) {
      if (result?.code === ResponseCode.NoRecord) {
        await this.clearUser()
      }
      return undefined
    }
    return parseUser(result.data)
  }

  refreshUser = async (force?: boolean) => {
    const user = await this.getUser()
    if (!user) {
      return
    }
    const refreshTokenExpirationTime = convertToDate(user.refreshTokenExpirationTime)
    if (force) {
      await this.refreshUserByRefreshToken(user.refreshToken, refreshTokenExpirationTime)
      return
    }
    const accessTokenExpirationTime = convertToDate(user.accessTokenExpirationTime)
    if (
      isNullOrWhiteSpace(user.accessToken) ||
      (accessTokenExpirationTime && accessTokenExpirationTime.getTime() <= Date.now() + 61 * 1000)
    ) {
      await this.refreshUserByRefreshToken(user.refreshToken, refreshTokenExpirationTime)
    }
  }

  adjustCurrentFileLength = async (delta: number) => {
    const user = await this.getUser()
    if (!user || !Number.isFinite(delta) || delta === 0) {
      return
    }
    await this.saveUser(
      {
        ...user,
        currentFileLength: Math.max(0, (user.currentFileLength ?? 0) + delta),
      },
      false,
    )
  }

  saveUser = async (value: User, isAutoRefresh?: boolean) => {
    if (!value) {
      return
    }
    value = this.omitNetdiskOauths(value)
    const user = await this.getUser()
    if (user?.refreshToken && user.refreshTokenExpirationTime) {
      if (!value.refreshToken && !value.refreshTokenExpirationTime) {
        value.refreshToken = user.refreshToken
        value.refreshTokenExpirationTime = user.refreshTokenExpirationTime
      }
    }
    if (isAutoRefresh && !user) {
      return
    }
    await this.deps.storage.set(this.userTable, this.identityKey, value)
    this.setCachedUser(value)
    this.deps.userSession.setCurrentUser(value)
  }

  clearUser = async () => {
    this.setCachedUser(undefined)
    this.deps.userSession.setCurrentUser(undefined)
    await this.deps.storage.delete(this.userTable, this.identityKey)
  }

  deleteUser = async (): Promise<AccountActionResult> => {
    const user = await this.getUser()
    if (!user) {
      return { success: false }
    }
    const result = asApiResult(
      await this.deps.apiClient.post('/reader/passport/delete', {}, true),
    )
    if (!result?.success) {
      return {
        success: false,
        message: result?.description ?? result?.message,
      }
    }
    await this.clearUser()
    return { success: true }
  }

  updateProfile = async (patch: UserProfilePatch): Promise<AccountActionResult> => {
    const user = await this.getUser()
    if (!user) {
      return { success: false }
    }
    const data: Record<string, string> = {}
    if (patch.nickName != null) {
      data.nickName = patch.nickName
    }
    if (patch.userFace != null) {
      data.userFace = patch.userFace
    }
    if (Object.keys(data).length === 0) {
      return { success: false }
    }
    const result = asApiResult(
      await this.deps.apiClient.post('/reader/user/update', {
        dataJson: JSON.stringify(data),
      }),
    )
    if (!result?.success) {
      return {
        success: false,
        message: result?.description ?? result?.message,
      }
    }
    await this.saveUser(
      {
        ...user,
        ...(patch.nickName != null ? { nickName: patch.nickName } : {}),
        ...(patch.userFace != null ? { userFace: patch.userFace } : {}),
      },
      false,
    )
    return { success: true }
  }

  bindEmail = async (email: string, verifyCode: string): Promise<AccountActionResult> => {
    const user = await this.getUser()
    if (!user) {
      return { success: false }
    }
    const result = asApiResult(
      await this.deps.apiClient.post('/reader/user/bindemail', {
        email,
        verifyCode,
      }),
    )
    if (!result?.success) {
      return {
        success: false,
        message: result?.description ?? result?.message,
      }
    }
    await this.saveUser(
      {
        ...user,
        email,
      },
      false,
    )
    return { success: true }
  }

  private refreshUserByQueryAccessToken = async () => {
    try {
      if (typeof window === 'undefined') {
        return
      }
      const fullUrl = getFullUrl(window.location.href)
      const routeType = getParameterValue(fullUrl.searchParams, 'routeType')
      const queryAccessToken = getParameterValue(fullUrl.searchParams, 'accessToken')
      if (!queryAccessToken) {
        if (routeType === 'members') {
          await this.clearUser()
        }
        return
      }
      const user = await this.getUser()
      if (this.deps.userSession.isLoggedIn() && user?.accessToken) {
        const userId = readJwtUserId(user.accessToken)
        const queryUserId = readJwtUserId(queryAccessToken)
        if (userId && userId === queryUserId) {
          return
        }
      }
      await this.clearUser()
      const remoteUser = await this.fetchUser(queryAccessToken, 'accessToken')
      if (remoteUser) {
        await this.saveUser(remoteUser, false)
        this.deps.events.emit(UserEventNames.RefreshUserSuccessfully, remoteUser)
      }
    } catch {
      // ignore query-token bootstrap failures
    }
  }

  private autoRefreshUser = async () => {
    if (this.refreshTokenTimer) {
      clearTimeout(this.refreshTokenTimer)
      this.refreshTokenTimer = undefined
    }
    try {
      await this.refreshUser(this.isStartup)
      this.isStartup = false
    } catch {
      // ignore periodic refresh failures
    }
    this.refreshTokenTimer = setTimeout(() => {
      void this.autoRefreshUser()
    }, this.checkPeriod)
  }

  /** Netdisk tickets live in their own store. Account records must not keep them. */
  private omitNetdiskOauths = (user: User): User => {
    if (!user.oauths?.some((item) => item.scopeType === 'netdisk')) {
      return user
    }
    return {
      ...user,
      oauths: user.oauths.filter((item) => item.scopeType !== 'netdisk'),
    }
  }

  private setCachedUser = (value: User | undefined) => {
    this.currentUser = value
    this.hasLoadedUser = true
  }

  private refreshUserByRefreshToken = async (
    refreshToken: string,
    refreshTokenExpirationTime: Date | null,
  ) => {
    if (
      isNullOrWhiteSpace(refreshToken) ||
      !refreshTokenExpirationTime ||
      refreshTokenExpirationTime <= new Date()
    ) {
      return
    }
    const remoteUser = await this.fetchUser(refreshToken, 'refreshToken')
    if (remoteUser) {
      await this.saveUser(remoteUser, true)
      this.deps.events.emit(UserEventNames.RefreshUserSuccessfully, remoteUser)
    }
  }
}
