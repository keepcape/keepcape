import { JsonConvert, type IEventEmitter } from '@foxycape/core/kernal'
import type { OauthPlatform, OauthScopeType, User } from './types'
import type { IUserSession } from './IUserSession'
import { UserEventNames } from './UserEventNames'

export type { IUserSession } from './IUserSession'

export const createUserSession = (): IUserSession => {
  let currentUser: User | undefined
  const listeners = new Set<() => void>()
  let isBound = false

  const notify = () => {
    for (const listener of listeners) {
      listener()
    }
  }

  const setCurrentUser = (value?: User) => {
    currentUser = value ? { ...value } : undefined
    notify()
  }

  const onLoginOrRefresh = (value?: User) => {
    if (value) {
      currentUser = value
      notify()
    }
  }

  const onLogout = () => {
    currentUser = undefined
    notify()
  }

  const bind = (events: IEventEmitter) => {
    if (isBound) {
      return
    }
    isBound = true
    events.on(UserEventNames.LoginSuccessfully, onLoginOrRefresh)
    events.on(UserEventNames.RefreshUserSuccessfully, onLoginOrRefresh)
    events.on(UserEventNames.Logout, onLogout)
  }

  const isVip = () =>
    !!(currentUser && currentUser.isVip === 1 && !currentUser.vipState?.expired)

  const isLoggedIn = () => {
    const user = currentUser
    if (
      !user?.accessToken ||
      !user.accessTokenExpirationTime ||
      !user.refreshToken ||
      !user.refreshTokenExpirationTime
    ) {
      return false
    }
    const now = Date.now()
    return (
      new Date(user.accessTokenExpirationTime).getTime() > now &&
      new Date(user.refreshTokenExpirationTime).getTime() > now
    )
  }

  const findOauth = (platform: OauthPlatform, scope: OauthScopeType) =>
    currentUser?.oauths?.find((item) => item.platformName === platform && item.scopeType === scope)

  return {
    getCurrentUser: () => currentUser,
    setCurrentUser,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    bind,
    isVip,
    isLoggedIn,
    findOauth,
  }
}

export const parseUser = (data: unknown): User | undefined => {
  if (data == null) {
    return undefined
  }
  return JsonConvert.parse(JsonConvert.stringify(data)) as User
}

const decodeJwt = (jwt: string): Record<string, unknown> | undefined => {
  try {
    const payload = jwt.split('.')[1]
    if (!payload) {
      return undefined
    }
    const normalized = payload.replace(/-/g, '+').replace(/_/g, '/')
    const padded = normalized.padEnd(Math.ceil(normalized.length / 4) * 4, '=')
    return JSON.parse(atob(padded)) as Record<string, unknown>
  } catch {
    return undefined
  }
}

export const readJwtUserId = (accessToken: string): string | undefined => {
  const payload = decodeJwt(accessToken)
  const rawUser = payload?.user
  if (typeof rawUser !== 'string') {
    return undefined
  }
  try {
    const user = JSON.parse(rawUser) as { UserId?: string }
    return user?.UserId
  } catch {
    return undefined
  }
}
