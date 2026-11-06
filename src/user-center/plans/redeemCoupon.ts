import { asApiResult } from '@/account'
import type { IApiClient } from '@/network'

const readError = (result: { description?: string; message?: string } | null | undefined, fallback: string) =>
  result?.description || result?.message || fallback

export const redeemCoupon = async (apiClient: IApiClient, couponCode: string) => {
  const result = asApiResult(
    await apiClient.post('/reader/pay/redeemcoupon', { couponCode: couponCode.trim() }, true),
  )
  if (!result?.success) {
    throw new Error(readError(result, 'coupon_invalid'))
  }
}
