import { ref } from 'vue'
import type { IEventEmitter } from '@foxycape/core/kernal'
import type { OauthPlatform, OauthScopeType, User } from './types'
import { UserEventNames } from './UserEventNames'

export const currentUser = ref<User | undefined>()

let isBound = false

export const setCurrentUser = (value?: User) => {
  currentUser.value = value ? { ...value } : undefined
}

const onLoginOrRefresh = (value?: User) => {
  if (value) {
    currentUser.value = value
  }
}

const onLogout = () => {
  currentUser.value = undefined
}

export const bindUserSession = (events: IEventEmitter) => {
  if (isBound) {
    return
  }
  isBound = true
  events.on(UserEventNames.LoginSuccessfully, onLoginOrRefresh)
  events.on(UserEventNames.RefreshUserSuccessfully, onLoginOrRefresh)
  events.on(UserEventNames.Logout, onLogout)
}

export const isVip = () =>
  !!(currentUser.value && currentUser.value.isVip === 1 && !currentUser.value.vipState?.expired)

export const isLoggedIn = () => {
  const user = currentUser.value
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

export const findOauth = (platform: OauthPlatform, scope: OauthScopeType) =>
  currentUser.value?.oauths?.find((item) => item.platformName === platform && item.scopeType === scope)
