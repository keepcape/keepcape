export const APPLE_PREPARED_ORDER_KEY = 'keepcape.applePreparedOrderId'

export const readApplePreparedOrderId = () => {
  try {
    return window.localStorage.getItem(APPLE_PREPARED_ORDER_KEY)?.trim() || ''
  } catch {
    return ''
  }
}

export const writeApplePreparedOrderId = (orderId: string) => {
  const id = orderId.trim()
  if (!id) {
    return
  }
  try {
    window.localStorage.setItem(APPLE_PREPARED_ORDER_KEY, id)
  } catch {
    // 浏览器禁止写入本地存储时，这次恢复只能不带预下单号。
  }
}

export const clearApplePreparedOrderId = (orderId: string) => {
  if (readApplePreparedOrderId() !== orderId.trim()) {
    return
  }
  try {
    window.localStorage.removeItem(APPLE_PREPARED_ORDER_KEY)
  } catch {
    // 清不掉时，下一次成功的校验还会再试。
  }
}
