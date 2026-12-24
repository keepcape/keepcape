import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import CheckoutPage from '@/components/user-center/plans/CheckoutPage.vue'
import { setHostContext } from '@/hostContext'
import { resetStoreDisplayPrices } from '@/components/user-center/plans/storeDisplayPrices'
import { useHomeShellStore } from '@/stores'
import { useCheckoutStore } from '@/stores/useCheckoutStore'
import { attachCheckoutHost } from './checkoutTestHost'
import type { PlanSku } from '@/user-center/plans/planTypes'

vi.mock('qrcode', () => ({
  default: {
    toCanvas: vi.fn(async () => undefined),
  },
}))

const purchase = vi.fn(async () => ({ status: 'pending', from: 'web', type: 'sdk' }))

const setCheckoutHost = (host: Record<string, unknown>) => {
  attachCheckoutHost(host)
}

const sku: PlanSku = {
  id: 'pro-month',
  goodsId: '4',
  planId: 'keepcape.pro.month',
  title: 'Pro',
  currentPrice: 18,
  currencySymbol: '¥',
  currency: 'CNY',
  membershipType: 1,
  type: 2,
  goodsType: 3,
  serviceKind: 'pro',
}

const mountCheckout = () => {
  const pinia = createPinia()
  const home = useHomeShellStore(pinia)
  const checkout = useCheckoutStore(pinia)
  home.openUserSection('checkout')
  checkout.pendingSku = sku
  return {
    pinia,
    home,
    checkout,
    wrapper: mount(CheckoutPage, {
      attachTo: document.body,
      global: {
        plugins: [pinia],
      },
    }),
  }
}

describe('CheckoutPage', () => {
  afterEach(() => {
    document.body.replaceChildren()
    setHostContext(undefined as never)
    resetStoreDisplayPrices()
    purchase.mockClear()
  })

  it('waits for confirm before starting PayPal and then hides loading', async () => {
    setCheckoutHost({
      payment: { purchase },
      account: { refreshUser: vi.fn() },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-checkout-page"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="user-center-checkout-summary"]').text()).toContain('Pro')
    expect(wrapper.get('[data-id="user-center-checkout-price"]').text()).toContain('¥18')
    await wrapper.get('[data-id="user-center-checkout-paypal"]').trigger('click')
    await flushPromises()
    expect(purchase).not.toHaveBeenCalled()
    expect(wrapper.find('[data-id="user-center-checkout-pay-view"]').isVisible()).toBe(false)
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(purchase).toHaveBeenCalledWith(
      'paypal',
      '4',
      'pro-month',
      expect.objectContaining({
        paypalButtonContainer: '#user-center-paypal-button-container',
      }),
    )
    expect(wrapper.get('[data-id="user-center-checkout-pay-view"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-checkout-loading"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Loading PayPal')
  })

  it('returns to platform selection from the PayPal page', async () => {
    setCheckoutHost({
      payment: { purchase, cancel: vi.fn() },
      account: { refreshUser: vi.fn() },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-paypal"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-back"]').trigger('click')
    expect(wrapper.find('[data-id="user-center-checkout-pay-view"]').isVisible()).toBe(false)
    expect(wrapper.get('[data-id="user-center-checkout-methods"]').exists()).toBe(true)
  })

  it('opens an Alipay window when confirming checkout', async () => {
    const payWindow = { location: { href: '' }, close: vi.fn() }
    vi.stubGlobal('open', vi.fn(() => payWindow))
    setCheckoutHost({
      payment: { purchase },
      account: { refreshUser: vi.fn() },
      appConfig: { payment: { platforms: ['alipay'] } },
      settings: { appearance: { language: 'zh-CN' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-alipay"]').trigger('click')
    expect(wrapper.find('[data-id="user-center-checkout-pay-view"]').isVisible()).toBe(false)
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(window.open).toHaveBeenCalled()
    expect(purchase).toHaveBeenCalledWith(
      'alipay',
      '4',
      'pro-month',
      expect.objectContaining({ payWindow }),
    )
    expect(wrapper.find('[data-id="user-center-checkout-pay-view"]').isVisible()).toBe(false)
    vi.unstubAllGlobals()
  })

  it('keeps native checkout open and skips the Alipay popup', async () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    purchase.mockResolvedValue({ status: 'pending', from: 'native' })
    setCheckoutHost({
      payment: { purchase, isNative: true },
      account: { refreshUser: vi.fn() },
      appConfig: { payment: { platforms: ['alipay'] } },
      settings: { appearance: { language: 'zh-CN' } },
    } as never)
    const { wrapper, checkout } = mountCheckout()
    checkout.catalogSkus = [sku]
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-alipay"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(open).not.toHaveBeenCalled()
    expect(purchase).toHaveBeenCalledWith(
      'alipay',
      '4',
      'pro-month',
      expect.objectContaining({
        payWindow: null,
        productId: 'keepcape.pro.month',
        buyType: 'subscription',
        products: [
          {
            productId: 'keepcape.pro.month',
            buyType: 'subscription',
            useType: 'consumable',
          },
        ],
      }),
    )
    expect(checkout.pendingSku?.id).toBe('pro-month')
    expect(wrapper.get('[data-id="user-center-checkout-waiting"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-checkout-pay-view"]').isVisible()).toBe(false)
    vi.unstubAllGlobals()
  })

  it('shows the store price on Apple checkout and does not show the database discount', async () => {
    const post = vi.fn(async () => ({
      success: true,
      data: { buyerDiscountRate: 0.2, payAmount: 1, originalAmount: 18 },
    }))
    const quoteStoreOfferPrice = vi.fn(async () => ({
      productId: 'keepcape.pro.month',
      formattedPrice: '$1.00',
    }))
    setCheckoutHost({
      payment: {
        purchase,
        isNative: true,
        listStorePrices: async () => [
          {
            productId: 'keepcape.pro.month',
            formattedPrice: '$9.99',
            amount: 9.99,
            currencyCode: 'USD',
          },
        ],
        quoteStoreOfferPrice,
      },
      device: { getOS: () => 'ios' },
      apiClient: { post },
      account: { refreshUser: vi.fn() },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper, checkout } = mountCheckout()
    checkout.catalogSkus = [sku]
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-checkout-price"]').text()).toContain('$9.99')
    expect(wrapper.text()).not.toContain('¥18')
    await wrapper.get('[data-id="user-center-checkout-have-code"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-code-input"]').setValue('SAVE')
    await wrapper.get('[data-id="user-center-checkout-apply-code"]').trigger('click')
    await flushPromises()
    expect(quoteStoreOfferPrice).not.toHaveBeenCalled()
    expect(wrapper.get('[data-id="user-center-checkout-price"]').text()).toContain('$9.99')
    expect(wrapper.get('[data-id="user-center-checkout-code-applied"]').text()).toContain('Referral code applied')
    expect(wrapper.text()).not.toContain('¥1.00')
    expect(wrapper.find('[data-id="user-center-checkout-original-price"]').exists()).toBe(false)
  })

  it('shows the Google offer price and keeps the wallet discount on PayPal', async () => {
    const post = vi.fn(async () => ({
      success: true,
      data: { buyerDiscountRate: 0.2, payAmount: 14.4, originalAmount: 18 },
    }))
    const quoteStoreOfferPrice = vi.fn(async () => ({
      productId: 'keepcape.pro.month',
      formattedPrice: '$7.99',
      amount: 7.99,
      currencyCode: 'USD',
    }))
    setCheckoutHost({
      payment: {
        purchase,
        isNative: true,
        listStorePrices: async () => [
          {
            productId: 'keepcape.pro.month',
            formattedPrice: '$9.99',
            amount: 9.99,
            currencyCode: 'USD',
          },
        ],
        quoteStoreOfferPrice,
      },
      device: { getOS: () => 'android' },
      apiClient: { post },
      appConfig: { apiSettings: { appId: '15' } },
      account: { refreshUser: vi.fn() },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper, checkout } = mountCheckout()
    checkout.catalogSkus = [sku]
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-have-code"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-code-input"]').setValue('SAVE')
    await wrapper.get('[data-id="user-center-checkout-apply-code"]').trigger('click')
    await flushPromises()
    expect(quoteStoreOfferPrice).toHaveBeenCalled()
    expect(wrapper.get('[data-id="user-center-checkout-price"]').text()).toContain('$7.99')
    expect(wrapper.get('[data-id="user-center-checkout-original-price"]').text()).toContain('$9.99')
    expect(wrapper.text()).not.toContain('¥14.40')
    wrapper.unmount()

    setCheckoutHost({
      payment: { purchase },
      apiClient: { post },
      account: { refreshUser: vi.fn() },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const paypal = mountCheckout()
    await flushPromises()
    expect(paypal.wrapper.get('[data-id="user-center-checkout-price"]').text()).toContain('¥18')
    await paypal.wrapper.get('[data-id="user-center-checkout-have-code"]').trigger('click')
    await paypal.wrapper.get('[data-id="user-center-checkout-code-input"]').setValue('SAVE')
    await paypal.wrapper.get('[data-id="user-center-checkout-apply-code"]').trigger('click')
    await flushPromises()
    expect(paypal.wrapper.get('[data-id="user-center-checkout-price"]').text()).toContain('¥14.40')
    expect(paypal.wrapper.get('[data-id="user-center-checkout-original-price"]').text()).toContain('¥18')
    paypal.wrapper.unmount()
  })

  it('does not show the database price or start Apple checkout before the store price loads', async () => {
    setCheckoutHost({
      payment: { purchase, isNative: true, listStorePrices: async () => [] },
      device: { getOS: () => 'ios' },
      account: { refreshUser: vi.fn() },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-checkout-price"]').text()).toContain('Price unavailable')
    expect(wrapper.text()).not.toContain('¥18')
    expect(wrapper.get('[data-id="user-center-checkout-confirm"]').attributes('disabled')).toBeDefined()
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(purchase).not.toHaveBeenCalled()
  })

  it('keeps the Google list price when the offer price cannot be loaded', async () => {
    const post = vi.fn(async () => ({
      success: true,
      data: { buyerDiscountRate: 0.2, payAmount: 14.4, originalAmount: 18 },
    }))
    const quoteStoreOfferPrice = vi.fn(async () => null)
    setCheckoutHost({
      payment: {
        purchase,
        isNative: true,
        listStorePrices: async () => [
          {
            productId: 'keepcape.pro.month',
            formattedPrice: '$9.99',
            amount: 9.99,
            currencyCode: 'USD',
          },
        ],
        quoteStoreOfferPrice,
      },
      device: { getOS: () => 'android' },
      apiClient: { post },
      appConfig: { apiSettings: { appId: '15' } },
      account: { refreshUser: vi.fn() },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-have-code"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-code-input"]').setValue('SAVE')
    await wrapper.get('[data-id="user-center-checkout-apply-code"]').trigger('click')
    await flushPromises()
    expect(quoteStoreOfferPrice).toHaveBeenCalled()
    expect(wrapper.get('[data-id="user-center-checkout-code-error"]').text()).toContain(
      'store price is unavailable',
    )
    expect(wrapper.find('[data-id="user-center-checkout-code-applied"]').exists()).toBe(false)
    expect(wrapper.get('[data-id="user-center-checkout-price"]').text()).toContain('$9.99')
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(purchase).toHaveBeenCalledWith(
      'googlepay',
      '4',
      'pro-month',
      expect.objectContaining({ promotionCode: undefined }),
    )
  })

  it('hides Apple Pay branding and labels the button as subscribe or buy', async () => {
    setCheckoutHost({
      payment: { purchase, isNative: true },
      device: { getOS: () => 'ios' },
      account: { refreshUser: vi.fn() },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper, checkout } = mountCheckout()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-checkout-applepay"]').exists()).toBe(false)
    expect(wrapper.text()).not.toContain('Apple Pay')
    expect(wrapper.text()).not.toContain('Pay with Apple')
    expect(wrapper.text()).not.toContain('Choose a payment method')
    expect(wrapper.get('[data-id="user-center-checkout-confirm"]').text()).toContain('Subscribe')
    checkout.pendingSku = { ...sku, type: 1 }
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-checkout-confirm"]').text()).toContain('Buy')
  })

  it('shows a thrown checkout error on the payment method list', async () => {
    const payWindow = { location: { href: '' }, close: vi.fn() }
    vi.stubGlobal('open', vi.fn(() => payWindow))
    purchase.mockRejectedValueOnce(new Error('Failed to prepare order'))
    setCheckoutHost({
      payment: { purchase },
      account: { refreshUser: vi.fn() },
      appConfig: { payment: { platforms: ['alipay'] } },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-alipay"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(payWindow.close).toHaveBeenCalled()
    expect(wrapper.get('[data-id="user-center-checkout-failed"]').text()).toContain('Failed to prepare order')
    expect(document.body.textContent).toContain('Failed to prepare order')
    vi.unstubAllGlobals()
  })

  it('shows an object error from the payment callback on the pay view', async () => {
    purchase.mockImplementationOnce(async (_platform, _goodsId, _skuId, options) => {
      await options?.onError?.({ message: 'Card declined' })
      return { status: 'pending', from: 'web', type: 'sdk' }
    })
    setCheckoutHost({
      payment: { purchase },
      account: { refreshUser: vi.fn() },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-paypal"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-checkout-pay-view"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="user-center-checkout-failed"]').text()).toContain('Card declined')
  })

  it('shows a failed result description and falls back when it is missing', async () => {
    const payWindow = { location: { href: '' }, close: vi.fn() }
    vi.stubGlobal('open', vi.fn(() => payWindow))
    purchase.mockResolvedValueOnce({ status: 'failed', description: 'Order expired' })
    setCheckoutHost({
      payment: { purchase },
      account: { refreshUser: vi.fn() },
      appConfig: { payment: { platforms: ['alipay'] } },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-alipay"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-checkout-failed"]').text()).toContain('Order expired')

    purchase.mockResolvedValueOnce({ status: 'failed' })
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-checkout-failed"]').text()).toContain('Could not start checkout')
    vi.unstubAllGlobals()
  })

  it('shows the popup-blocked reason on the payment method list', async () => {
    vi.stubGlobal('open', vi.fn(() => null))
    setCheckoutHost({
      payment: { purchase },
      account: { refreshUser: vi.fn() },
      appConfig: { payment: { platforms: ['alipay'] } },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-alipay"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(purchase).not.toHaveBeenCalled()
    expect(wrapper.get('[data-id="user-center-checkout-failed"]').text()).toContain(
      'Please allow pop-ups to continue with Alipay.',
    )
    vi.unstubAllGlobals()
  })

  it('skips the Alipay popup when the host can launch native checkout', async () => {
    const open = vi.fn()
    vi.stubGlobal('open', open)
    const canNative = vi.fn(async () => true)
    purchase.mockResolvedValue({ status: 'pending', from: 'native', orderId: '16' })
    setCheckoutHost({
      payment: { purchase, canNative, embedAlipayPage: true },
      account: { refreshUser: vi.fn() },
      appConfig: { payment: { platforms: ['alipay', 'wechatpay', 'paypal'] } },
      settings: { appearance: { language: 'zh-CN' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-alipay"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(canNative).toHaveBeenCalledWith('alipay')
    expect(open).not.toHaveBeenCalled()
    expect(wrapper.get('[data-id="user-center-checkout-pay-view"]').isVisible()).toBe(false)
    vi.unstubAllGlobals()
  })

  it('hides the referral code when the host does not support it', async () => {
    setCheckoutHost({
      payment: { purchase },
      supportsPromotionCode: () => false,
      account: { refreshUser: vi.fn() },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-checkout-have-code"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-checkout-code"]').exists()).toBe(false)
  })

  it('hides the referral code when checking out a token pack', async () => {
    setCheckoutHost({
      payment: { purchase },
      account: { refreshUser: vi.fn() },
      settings: { appearance: { language: 'en-US' } },
    } as never)
    const { wrapper, checkout } = mountCheckout()
    checkout.pendingSku = {
      id: 'pack-10',
      title: '100K pack',
      currentPrice: 6,
      currencySymbol: '¥',
      type: 1,
      goodsType: 6,
      includesAITokenCount: 100000,
      serviceKind: 'token',
    }
    await flushPromises()
    expect(wrapper.find('[data-id="user-center-checkout-have-code"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-checkout-code"]').exists()).toBe(false)
  })

  it('opens the WeChat QR page only when native checkout is unavailable', async () => {
    const canNative = vi.fn(async (platform: string) => platform !== 'wechatpay')
    purchase.mockResolvedValue({
      status: 'pending',
      from: 'web',
      type: 'qrcode',
      qrcodeUrl: 'weixin://pay/example',
    })
    setCheckoutHost({
      payment: { purchase, canNative },
      account: { refreshUser: vi.fn() },
      appConfig: { payment: { platforms: ['wechatpay'] } },
      settings: { appearance: { language: 'zh-CN' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-wechatpay"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-checkout-pay-view"]').isVisible()).toBe(true)
    expect(wrapper.get('[data-id="user-center-checkout-wechat-qr"]').isVisible()).toBe(true)
  })

  it('keeps installed WeChat on the waiting state instead of the QR page', async () => {
    const canNative = vi.fn(async () => true)
    purchase.mockResolvedValue({ status: 'pending', from: 'native', orderId: '91' })
    setCheckoutHost({
      payment: { purchase, canNative },
      account: { refreshUser: vi.fn() },
      appConfig: { payment: { platforms: ['wechatpay'] } },
      settings: { appearance: { language: 'zh-CN' } },
    } as never)
    const { wrapper } = mountCheckout()
    await flushPromises()
    await wrapper.get('[data-id="user-center-checkout-wechatpay"]').trigger('click')
    await wrapper.get('[data-id="user-center-checkout-confirm"]').trigger('click')
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-checkout-pay-view"]').isVisible()).toBe(false)
    expect(wrapper.get('[data-id="user-center-checkout-methods"]').isVisible()).toBe(true)
  })
})
