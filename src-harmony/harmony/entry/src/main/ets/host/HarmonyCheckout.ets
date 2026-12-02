import { bundleManager, common, Want } from '@kit.AbilityKit'
import * as wxopensdk from '@tencent/wechat_open_sdk'
import { AppWindowHost } from './AppWindowHost'
import { HarmonyPayResult } from './HarmonyPayResult'

export { HarmonyPayResult }

type WechatPending = (result: HarmonyPayResult) => void

let wxApi: wxopensdk.WXApi | null = null
let wxAppId: string = ''
let pendingWechat: WechatPending | null = null

class WeChatEventHandler implements wxopensdk.WXApiEventHandler {
  onReq(_req: wxopensdk.BaseReq): void {
  }

  onResp(resp: wxopensdk.BaseResp): void {
    if (!(resp instanceof wxopensdk.PayResp)) {
      return
    }
    const pending = pendingWechat
    pendingWechat = null
    if (!pending) {
      return
    }
    const payload = new HarmonyPayResult()
    payload.resultStatus = String(resp.errCode)
    payload.memo = resp.errStr == null ? '' : resp.errStr
    payload.result = payload.memo
    payload.payResult = resp.errCode === 0 ? 0 : -1
    pending(payload)
  }
}

const wxHandler = new WeChatEventHandler()

export const ensureWeChatApi = (appId: string): wxopensdk.WXApi | null => {
  const trimmed = appId.trim()
  if (trimmed.length === 0) {
    return wxApi
  }
  if (wxApi != null && wxAppId === trimmed) {
    return wxApi
  }
  wxAppId = trimmed
  wxApi = wxopensdk.WXAPIFactory.createWXAPI(trimmed)
  return wxApi
}

export const handleWeChatWant = (want: Want): void => {
  if (wxApi == null) {
    return
  }
  try {
    wxApi.handleWant(want, wxHandler)
  } catch (_error) {
  }
}

export const canAliPay = (): boolean => {
  try {
    return bundleManager.canOpenLink('alipays://platformapi/startApp')
  } catch (_error) {
    return false
  }
}

export const startAliPay = async (orderInfo: string): Promise<HarmonyPayResult> => {
  try {
    const alipay = await import('./HarmonyAliPay')
    return alipay.startAliPay(orderInfo)
  } catch (_error) {
    throw new Error('支付宝支付失败')
  }
}

export const canWeChatPay = (appId: string): boolean => {
  const api = ensureWeChatApi(appId)
  if (api == null) {
    return false
  }
  try {
    return api.isWXAppInstalled()
  } catch (_error) {
    return false
  }
}

export const startWeChatPay = (args: WechatPayRequest): Promise<HarmonyPayResult> => {
  const api = ensureWeChatApi(args.appId)
  const context: common.UIAbilityContext | undefined = AppWindowHost.abilityContext
  if (api == null || context == null) {
    return Promise.reject(new Error('微信支付失败'))
  }
  if (args.prepayId.length === 0 || args.sign.length === 0) {
    return Promise.reject(new Error('微信支付失败'))
  }
  const request = new wxopensdk.PayReq()
  request.appId = args.appId
  request.partnerId = args.partnerId
  request.prepayId = args.prepayId
  request.packageValue = args.packageValue.length > 0 ? args.packageValue : 'Sign=WXPay'
  request.nonceStr = args.nonceStr
  request.timeStamp = args.timeStamp
  request.sign = args.sign
  return new Promise<HarmonyPayResult>((resolve, reject) => {
    pendingWechat = resolve
    try {
      api.sendReq(context, request)
    } catch (error) {
      pendingWechat = null
      reject(error instanceof Error ? error : new Error('微信支付失败'))
    }
  })
}

export class WechatPayRequest {
  appId: string = ''
  partnerId: string = ''
  prepayId: string = ''
  packageValue: string = ''
  nonceStr: string = ''
  timeStamp: string = ''
  sign: string = ''
}
