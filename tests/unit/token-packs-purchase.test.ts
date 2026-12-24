import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { afterEach, describe, expect, it, vi } from 'vitest'
import TokenPacksPurchase from '@/components/user-center/plans/TokenPacksPurchase.vue'
import { setHostContext } from '@/hostContext'
import { setCurrentUser } from '../testUserSession'
import { useHomeShellStore } from '@/stores'
import { useCheckoutStore } from '@/stores/useCheckoutStore'
import { attachCheckoutHost } from './checkoutTestHost'

const get = vi.fn()

const findOverlay = (id: string) => document.querySelector(`[data-id="${id}"]`)

const mountPurchase = (open = true) => {
  const pinia = createPinia()
  return mount(TokenPacksPurchase, {
    attachTo: document.body,
    props: { open },
    global: {
      plugins: [pinia],
    },
  })
}

describe('TokenPacksPurchase', () => {
  afterEach(() => {
    document.body.replaceChildren()
    setHostContext(undefined as never)
    setCurrentUser(undefined)
    get.mockReset()
  })

  it('stays closed until opened', async () => {
    mountPurchase(false)
    await flushPromises()
    expect(findOverlay('user-center-plans-tokens')).toBeNull()
  })

  it('loads token packs in place when opened', async () => {
    get.mockResolvedValue({
      success: true,
      data: {
        itemList: [
          {
            id: 5,
            goodsType: 4,
            skus: [
              {
                id: 'pack-10',
                title: '100K pack',
                currentPrice: 6,
                currencySymbol: '¥',
                type: 1,
                includesAITokenCount: 100000,
                isOnShelf: 1,
              },
            ],
          },
        ],
      },
    })
    attachCheckoutHost({
      apiClient: { get },
      account: { refreshUser: vi.fn() },
      device: { getLanguage: () => 'en-US' },
      settings: { appearance: { language: 'en-US' } },
    })
    mountPurchase(true)
    await flushPromises()
    expect(findOverlay('user-center-plans-tokens')).toBeTruthy()
    expect(findOverlay('user-center-plan-sku-token')).toBeTruthy()
    expect(findOverlay('user-center-plans-tokens')?.textContent).toContain('A one-time purchase.')
  })

  it('opens checkout from a token pack buy button', async () => {
    get.mockResolvedValue({
      success: true,
      data: {
        itemList: [
          {
            id: 5,
            goodsType: 4,
            skus: [
              {
                id: 'pack-10',
                title: '100K pack',
                currentPrice: 6,
                currencySymbol: '¥',
                type: 1,
                includesAITokenCount: 100000,
                isOnShelf: 1,
              },
            ],
          },
        ],
      },
    })
    attachCheckoutHost({
      apiClient: { get },
      payment: { purchase: vi.fn() },
      account: { refreshUser: vi.fn() },
      device: { getLanguage: () => 'en-US' },
      settings: { appearance: { language: 'en-US' } },
    })
    setCurrentUser({
      accessToken: 'tok',
      accessTokenExpirationTime: new Date(Date.now() + 60_000),
      refreshToken: 'ref',
      refreshTokenExpirationTime: new Date(Date.now() + 60_000),
    } as never)
    const pinia = createPinia()
    const wrapper = mount(TokenPacksPurchase, {
      attachTo: document.body,
      props: { open: true },
      global: { plugins: [pinia] },
    })
    await flushPromises()
    const buy = findOverlay('user-center-plan-buy-token') as HTMLButtonElement | null
    expect(buy).toBeTruthy()
    expect(buy?.disabled).toBe(false)
    buy?.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flushPromises()
    expect(useHomeShellStore(pinia).userSection).toBe('checkout')
    expect(useCheckoutStore(pinia).pendingSku?.id).toBe('pack-10')
    wrapper.unmount()
  })
})
