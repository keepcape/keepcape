import type { IApiClient } from '@/api/IApiClient'
import type { IVerifyCode } from './IVerifyCode'

export class VerifyCode implements IVerifyCode {
  constructor(private readonly apiClient: IApiClient) {}

  send = async (account: string, smsType: number) => {
    const parameters = await this.apiClient.sign({
      account,
      smsType,
    })
    return this.apiClient.post('/reader/passport/SendVerifyCode', parameters)
  }
}
