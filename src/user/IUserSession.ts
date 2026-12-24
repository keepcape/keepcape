import type { IEventEmitter } from '@foxycape/core/kernal'
import type { Oauth, OauthPlatform, OauthScopeType, User } from './types'

export type IUserSession = {
  getCurrentUser: () => User | undefined
  setCurrentUser: (value?: User) => void
  subscribe: (listener: () => void) => () => void
  bind: (events: IEventEmitter) => void
  isVip: () => boolean
  isLoggedIn: () => boolean
  findOauth: (platform: OauthPlatform, scope: OauthScopeType) => Oauth | undefined
}
