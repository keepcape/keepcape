import type { IApiClient } from '@/api/IApiClient'

export class VerifyCode {
  constructor(private readonly apiClient: IApiClient) {}

  send = async (account: string, smsType: number) => {
    const parameters = await this.apiClient.sign({
      account,
      smsType,
    })
    return this.apiClient.post('/reader/passport/SendVerifyCode', parameters)
  }
}
