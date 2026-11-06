import { asApiResult, type ApiResult } from '@/account'
import type { IApiClient } from '@/network'

export const shareTopupResultText = (result: ApiResult | null | undefined) => {
  const extra = result as { message?: string } | null | undefined
  return result?.description || extra?.message || ''
}

export const isAlreadyShared = (result: ApiResult | null | undefined) =>
  shareTopupResultText(result).toLowerCase().includes('already shared')

export const canOfferShareReward = (loggedIn: boolean, exhausted: boolean, eligible: boolean) =>
  loggedIn && exhausted && eligible

export const checkShareTopupEligible = async (apiClient: IApiClient) =>
  asApiResult(await apiClient.post('/reader/share/topup', { check: true }, true))

export const claimShareTopup = async (apiClient: IApiClient) =>
  asApiResult(await apiClient.post('/reader/share/topup', { check: false }, true))
