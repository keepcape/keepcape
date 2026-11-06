import type { ILocale, INotifier } from '@foxycape/core/kernal'
import type { IApiClient } from '@/network/IApiClient'
import type { User } from '@/user/types'
import type { IAccount } from './IAccount'
import { asApiResult, parseUser } from './apiResult'

export type AiQuotaDeps = {
  apiClient: IApiClient
  account: IAccount
  locale: ILocale
  notifier?: INotifier
}

export class AiQuota {
  constructor(private readonly deps: AiQuotaDeps) {}

  markExhausted = async () => {
    const localUser = await this.deps.account.getUser()
    if (!localUser) {
      return
    }
    if ((localUser.availableAITokenCount ?? 0) === 0) {
      return
    }
    localUser.availableAITokenCount = 0
    await this.deps.account.saveUser(localUser, false)
  }

  updateAvailableAITokenCount = async () => {
    const result = asApiResult<User>(await this.deps.apiClient.get('/reader/ai/tokeninfo', {}, true))
    if (!result?.success) {
      return
    }
    const remoteUser = parseUser(result.data)
    const localUser = await this.deps.account.getUser()
    if (!remoteUser || !localUser) {
      return
    }
    localUser.availableAITokenCount = remoteUser.availableAITokenCount
    await this.deps.account.saveUser(localUser, false)
  }
}
