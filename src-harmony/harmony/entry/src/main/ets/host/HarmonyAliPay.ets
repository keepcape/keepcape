import { Pay } from '@cashier_alipay/cashiersdk'
import { HarmonyPayResult } from './HarmonyPayResult'

const textOf = (value: Object | string | undefined | null): string => {
  if (value == null) {
    return ''
  }
  return String(value)
}

const readAlipayAppId = (orderInfo: string): string => {
  const parts = orderInfo.split('&')
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index]
    if (part.indexOf('app_id=') === 0) {
      return decodeURIComponent(part.substring('app_id='.length))
    }
  }
  return ''
}

export const startAliPay = async (orderInfo: string): Promise<HarmonyPayResult> => {
  if (orderInfo.length === 0) {
    throw new Error('支付宝支付失败')
  }
  const pay = new Pay()
  const merchantAppId = readAlipayAppId(orderInfo)
  if (merchantAppId.length > 0) {
    pay.registerApp(merchantAppId)
  }
  const raw = await pay.pay(orderInfo, true)
  const status = textOf(raw.get('resultStatus'))
  const payload = new HarmonyPayResult()
  payload.result = textOf(raw.get('result'))
  payload.memo = textOf(raw.get('memo'))
  payload.resultStatus = status
  payload.payResult = status === '9000' ? 0 : -1
  return payload
}
