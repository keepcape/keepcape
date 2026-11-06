import type { HttpClientOptions } from '@foxycape/core/kernal/network/IHttpClient'
import type { IAccount } from './IAccount'
import { isRecord } from './apiResult'

export const ApiAccessTokenKey = 'X_Public_AccessToken'

export class AccessToken {
  constructor(private readonly account: IAccount) {}

  appendAccessToken = async (methodParameters: object, options?: HttpClientOptions) => {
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
