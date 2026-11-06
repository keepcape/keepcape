import type { IdentityTokenType, User } from '@/user/types'

export type UserProfilePatch = {
  nickName?: string
  userFace?: string
}

export type AccountActionResult = {
  success: boolean
  message?: string
}

export type IAccount = {
  initialize: () => Promise<void>
  getUser: () => Promise<User | undefined>
  getOwnerId: () => Promise<string>
  fetchUser: (identityToken: string, tokenType: IdentityTokenType) => Promise<User | undefined>
  refreshUser: (force?: boolean) => Promise<void>
  saveUser: (value: User, isAutoRefresh?: boolean) => Promise<void>
  adjustCurrentFileLength: (delta: number) => Promise<void>
  clearUser: () => Promise<void>
  deleteUser: () => Promise<AccountActionResult>
  updateProfile: (patch: UserProfilePatch) => Promise<AccountActionResult>
  bindEmail: (email: string, verifyCode: string) => Promise<AccountActionResult>
}
