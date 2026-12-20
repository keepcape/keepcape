import type { Oauth, OauthPlatform } from '@/user/types'

export interface INetdiskCredentials {
  remember: (oauth: Oauth) => Promise<boolean>
  readAccessToken: (platformName: OauthPlatform, forceRefresh?: boolean) => Promise<string>
  remove: (platformName: string) => Promise<boolean>
  takeHandoff: (customToken: string, platformName: string) => Promise<boolean>
}
