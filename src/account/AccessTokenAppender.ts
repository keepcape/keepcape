import type { HttpClientOptions } from '@foxycape/core/kernal/network/IHttpClient'
import { isRecord } from '@/lib/is'
import type { IAccount } from './IAccount'

export const ApiAccessTokenKey = 'X_Public_AccessToken'

export class AccessTokenAppender {
  constructor(private readonly account: IAccount) {}

  appendAccessToken = async (methodParameters: object, options?: HttpClientOptions) => {
    if (options?.requestBodyType !== 'raw' && Array.isArray(methodParameters)) {
      return
    }
    const user = await this.account.getUser()
    const accessToken = user?.accessToken ?? ''
    if (options?.requestBodyType === 'raw') {
      if (!options.headers) {
        options.headers = {}
      }
      options.headers[ApiAccessTokenKey] = accessToken
      return
    }
    if (methodParameters && isRecord(methodParameters)) {
      methodParameters[ApiAccessTokenKey] = accessToken
    }
  }
}
