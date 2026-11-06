import { isRecord } from '@/account/apiResult'

export const readVerifiedOrder = (data: unknown) => {
  if (isRecord(data)) {
    const orderId = data.orderId ?? data.OrderId
    const consumed = data.preparedOrderConsumed ?? data.PreparedOrderConsumed
    return {
      orderId: orderId == null ? '' : String(orderId),
      preparedOrderConsumed: consumed === true,
    }
  }
  return {
    orderId: data == null ? '' : String(data),
    preparedOrderConsumed: false,
  }
}
