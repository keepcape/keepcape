import { describe, expect, it, vi } from 'vitest'
import {
  formatOrderAmount,
  formatOrderMoney,
  getGoodsTypeText,
  getOrderId,
  getOrderKey,
  getPayStatusKind,
  getPayStatusText,
  getPayStatusTone,
  getPaymentPlatformText,
  getPurchaseTypeText,
  searchOrders,
} from '@/user-center/orders'

describe('orders helpers', () => {
  it('maps pay status to kind, tone and copy', () => {
    expect(getPayStatusKind(0)).toBe('failed')
    expect(getPayStatusKind(1)).toBe('finished')
    expect(getPayStatusKind(2)).toBe('unpaid')
    expect(getPayStatusKind(3)).toBe('refund')
    expect(getPayStatusKind(9)).toBe('pending')
    expect(getPayStatusKind()).toBe('pending')
    expect(getPayStatusTone('finished')).toBe('success')
    expect(getPayStatusTone('failed')).toBe('danger')
    expect(getPayStatusTone('unpaid')).toBe('muted')
    expect(getPayStatusText(1)).toEqual({
      key: 'userCenter.orderStatusFinished',
      fallback: 'Finished',
    })
  })

  it('resolves payment platform, goods type and purchase type', () => {
    expect(getPaymentPlatformText('alipay')).toEqual({
      key: 'userCenter.orderPayAlipay',
      fallback: 'Alipay',
    })
    expect(getPaymentPlatformText('unknown-pay')).toEqual({
      key: 'unknown-pay',
      fallback: 'unknown-pay',
    })
    expect(getPaymentPlatformText()).toEqual({
      key: 'userCenter.orderDash',
      fallback: '-',
    })
    expect(getGoodsTypeText(3)).toEqual({
      key: 'userCenter.orderGoodsVip',
      fallback: 'Membership',
    })
    expect(getGoodsTypeText(6)).toEqual({
      key: 'userCenter.orderGoodsAiTraffic',
      fallback: 'Token pack',
    })
    expect(getGoodsTypeText(7)).toEqual({
      key: 'userCenter.orderGoodsStorage',
      fallback: 'Storage pack',
    })
    expect(getGoodsTypeText(99)).toEqual({
      key: 'userCenter.orderDash',
      fallback: '-',
    })
    expect(getPurchaseTypeText(2)).toEqual({
      key: 'userCenter.orderPurchaseSubscription',
      fallback: 'Subscription',
    })
    expect(getPurchaseTypeText()).toEqual({
      key: 'userCenter.orderDash',
      fallback: '-',
    })
  })

  it('formats money and amount display parts', () => {
    expect(formatOrderMoney(12.5)).toBe('12.50')
    expect(formatOrderMoney()).toBe('0.00')
    expect(formatOrderMoney(Number.NaN)).toBe('0.00')
    expect(formatOrderAmount({ currency: 'CNY', currencySymbol: '¥', totalMoney: 99 })).toEqual({
      currency: 'CNY',
      symbol: '¥',
      amount: '99.00',
    })
    expect(formatOrderAmount({})).toEqual({
      currency: '',
      symbol: '¥',
      amount: '0.00',
    })
  })

  it('normalizes string or number id for the list key', () => {
    expect(getOrderId(' order-1 ')).toBe('order-1')
    expect(getOrderId(10086)).toBe('10086')
    expect(getOrderId()).toBe('')
    expect(getOrderKey({ id: 'order-1', payOrderId: 'pay-1' }, 0)).toBe('order-1')
    expect(getOrderKey({ id: 10086, payOrderId: 'pay-1' }, 0)).toBe('10086')
    expect(getOrderKey({ id: '  ' }, 3)).toBe('order-3')
  })

  it('loads itemList from the search API', async () => {
    const get = vi.fn(async () => ({
      success: true,
      data: { itemList: [{ title: 'Annual VIP', id: 'order-1', payOrderId: 'pay-1' }], totalPage: 3 },
    }))
    await expect(searchOrders({ get } as never, 2)).resolves.toEqual({
      items: [{ title: 'Annual VIP', id: 'order-1', payOrderId: 'pay-1' }],
      totalPage: 3,
    })
    expect(get).toHaveBeenCalledWith('/reader/order/search', { ps: 100, cp: 2 }, true)
  })

  it('treats a missing total page as a single page', async () => {
    const get = async () => ({
      success: true,
      data: { itemList: [{ title: 'Annual VIP', id: 'order-1' }] },
    })
    await expect(searchOrders({ get } as never, 1)).resolves.toEqual({
      items: [{ title: 'Annual VIP', id: 'order-1' }],
      totalPage: 1,
    })
  })

  it('throws when the search API fails', async () => {
    const get = async () => ({ success: false, description: 'nope' })
    await expect(searchOrders({ get } as never, 1)).rejects.toThrow('nope')
  })
})
