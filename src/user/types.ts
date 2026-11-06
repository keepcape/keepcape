export interface User {
  id: string
  accountId: string
  refreshToken: string
  refreshTokenExpirationTime: Date
  accessToken: string
  accessTokenExpirationTime: Date
  maxFileCount: number
  currentFileCount: number
  maxFileLength: number
  currentFileLength: number
  allowUploadMaxFileLength: number
  confirmedTryFeatureDate: Date
  nickName: string
  email: string
  description: string
  userFace: string
  isVip?: number
  vipState?: VipState
  /** Account subscription tier when the server sends it: none / sync / plus */
  planTier?: 'none' | 'basic' | 'pro'
  oauths?: Oauth[]
  /** Whether cloud data sync is enabled */
  enableCloudDataSync: boolean
  /** Whether to sync resource files */
  enableResourceFileSync: boolean
  /** Account-level book sync scope */
  bookSyncScope?: 'all' | 'selected'
  /** Account-level object store */
  storageBackend?: 'official'
  currencySymbol?: string
  balance?: number
  availableAITokenCount?: number
  /** Promotion code appended to shared card links as `msid`. */
  msid?: string
}

export interface VipState {
  /** VIP description */
  title?: string
  /** VIP start time */
  startTime?: Date
  /** VIP end time */
  endTime?: Date
  expired?: boolean
  /** Purchase type: 1 = one-time order, 2 = subscription */
  purchasetype: number
  unsubscribed?: boolean
  /** Whether this is a lifetime membership: 1 = yes, 0 = no */
  permanently?: boolean
  /** Subscription kind from the purchased SKU: basic / pro. Legacy sync / plus are still accepted. */
  serviceKind?: 'basic' | 'pro' | 'sync' | 'plus'
}

export interface Oauth {
  id?: string
  accessToken?: string
  accessTokenExpiry?: Date | string
  platformName?: string
  scopeType?: string
  /** Device key for refreshing a netdisk token. The provider refresh token stays on the server. */
  clientToken?: string
}

export type OauthPlatform = 'google' | 'microsoft' | 'dropbox' | 'baidu' | string

export type IdentityTokenType = 'disposableToken' | 'refreshToken' | 'accessToken'

export type OauthScopeType = 'netdisk' | 'user'

export const LoginErrorCode = {
  MissingAccount: 1,
  MissingPassword: 2,
  ExternalIdTooShort: 3,
  InvalidPassword: 4,
  UserNotFound: 5,
  UserDisabled: 6,
  NoPassword: 7,
  WrongPassword: 8,
  WrongVerifyCode: 9,
  InvalidAccountFormat: 10,
  NoAvailableSms: 11,
  SmsExpired: 12,
} as const

export type LoginErrorCodeValue = (typeof LoginErrorCode)[keyof typeof LoginErrorCode]

export const SmsType = {
  Register: 1,
  FindPassword: 2,
  Login: 3,
  BindEmail: 4,
} as const

export type SmsTypeValue = (typeof SmsType)[keyof typeof SmsType]

