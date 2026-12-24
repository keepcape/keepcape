import type { IDevice } from '@foxycape/core/kernal'
import type { IApiClient } from '@/api/IApiClient'
import type { IAccount } from '@/account'
import type { IPayment } from '@/payment/IPayment'

export type RestorePurchasesDeps = {
  device: Pick<IDevice, 'getOS' | 'getLanguage'>
  payment?: IPayment
  apiClient: IApiClient
  account?: Pick<IAccount, 'refreshUser'>
  isLoggedIn: () => boolean
}

export interface IRestorePurchases {
  canRestore: () => boolean
  restore: (t: (key: string, fallback: string) => string) => Promise<boolean>
}
