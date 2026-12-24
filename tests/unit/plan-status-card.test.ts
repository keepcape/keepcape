import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PlanStatusCard from '@/components/user-center/plans/PlanStatusCard.vue'
import { setHostContext } from '@/hostContext'
import { setCurrentUser, type User } from '../testUserSession'

const mountCard = () =>
  mount(PlanStatusCard, {
    attachTo: document.body,
  })

const signIn = () => {
  const future = new Date(Date.now() + 60_000)
  setCurrentUser({
    accessToken: 'tok',
    accessTokenExpirationTime: future,
    refreshToken: 'ref',
    refreshTokenExpirationTime: future,
  } as User)
}

describe('PlanStatusCard', () => {
  afterEach(() => {
    document.body.replaceChildren()
    setHostContext(undefined as never)
    setCurrentUser(undefined)
  })

  it('expands a redeem code field inside the current plan card', async () => {
    signIn()
    const wrapper = mountCard()
    const toggle = wrapper.get('[data-id="user-center-plans-redeem-toggle"]')
    const membership = wrapper.get('[data-id="user-center-membership"]')
    expect(membership.element.contains(toggle.element)).toBe(true)
    expect(wrapper.find('[data-id="user-center-plans-redeem-input"]').exists()).toBe(false)
    await toggle.trigger('click')
    expect(wrapper.find('[data-id="user-center-plans-redeem-toggle"]').exists()).toBe(false)
    const input = wrapper.get('[data-id="user-center-plans-redeem-input"]')
    expect(membership.element.contains(input.element)).toBe(true)
    await wrapper.get('[data-id="user-center-plans-redeem-form"]').trigger('submit')
    expect(wrapper.get('[data-id="user-center-plans-redeem-error"]').text()).toContain('Enter a redeem code')
    await input.setValue('  ')
    await wrapper.get('[data-id="user-center-plans-redeem-form"]').trigger('submit')
    expect(wrapper.get('[data-id="user-center-plans-redeem-error"]').text()).toContain('Enter a redeem code')
    await wrapper.get('[data-id="user-center-plans-redeem-close"]').trigger('click')
    expect(wrapper.find('[data-id="user-center-plans-redeem-input"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plans-redeem-toggle"]').exists()).toBe(true)
  })

  it('redeems a code and refreshes the current user', async () => {
    const post = vi.fn(async () => ({ success: true }))
    const refreshUser = vi.fn(async () => undefined)
    setHostContext({
      apiClient: { post },
      account: { refreshUser },
    } as never)
    signIn()
    const wrapper = mountCard()
    await wrapper.get('[data-id="user-center-plans-redeem-toggle"]').trigger('click')
    await wrapper.get('[data-id="user-center-plans-redeem-input"]').setValue('GIFT-YEAR')
    await wrapper.get('[data-id="user-center-plans-redeem-form"]').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenCalledWith('/reader/pay/redeemcoupon', { couponCode: 'GIFT-YEAR' }, true)
    expect(refreshUser).toHaveBeenCalledWith(true)
    expect(wrapper.find('[data-id="user-center-plans-redeem-input"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="user-center-plans-redeem-error"]').exists()).toBe(false)
  })

  it('shows a used redeem code error', async () => {
    const post = vi.fn(async () => ({ success: false, description: 'coupon_used' }))
    setHostContext({
      apiClient: { post },
      account: { refreshUser: vi.fn() },
    } as never)
    signIn()
    const wrapper = mountCard()
    await wrapper.get('[data-id="user-center-plans-redeem-toggle"]').trigger('click')
    await wrapper.get('[data-id="user-center-plans-redeem-input"]').setValue('USED-CODE')
    await wrapper.get('[data-id="user-center-plans-redeem-form"]').trigger('submit')
    await flushPromises()
    expect(wrapper.get('[data-id="user-center-plans-redeem-error"]').text()).toContain('already been used')
  })
})
