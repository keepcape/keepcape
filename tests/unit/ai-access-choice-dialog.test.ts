import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import AiAccessChoiceDialog from '@/components/reader-chrome/ai/AiAccessChoiceDialog.vue'
import { setCurrentUser } from '../testUserSession'
import type { User } from '@/user/types'

const loggedIn = (overrides: Partial<User> = {}): User =>
  ({
    accessToken: 'tok',
    accessTokenExpirationTime: new Date(Date.now() + 60_000),
    refreshToken: 'ref',
    refreshTokenExpirationTime: new Date(Date.now() + 60_000),
    ...overrides,
  }) as User

describe('AiAccessChoiceDialog', () => {
  afterEach(() => {
    setCurrentUser(undefined)
  })

  it('offers login and a key when the user still needs to sign in', () => {
    const wrapper = mount(AiAccessChoiceDialog, {
      props: { mode: 'need-login' },
    })
    expect(wrapper.find('[data-id="ai-access-login-official"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="ai-access-configure-key"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="ai-access-quota-menu"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="ai-access-join-basic"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="ai-access-upgrade-pro"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="ai-access-buy-tokens"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="ai-access-share-reward"]').exists()).toBe(false)
  })

  it('offers a plan and a token pack when a signed-in free user is out of quota', async () => {
    setCurrentUser(loggedIn({ isVip: 0 }))
    const wrapper = mount(AiAccessChoiceDialog, {
      props: { mode: 'quota' },
    })
    expect(wrapper.find('[data-id="ai-access-buy-tokens"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="ai-access-buy-tokens"]').classes()).toContain('bg-primary')
    expect(wrapper.find('[data-id="ai-access-join-basic"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="ai-access-upgrade-pro"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="ai-access-configure-key"]').exists()).toBe(true)
    await wrapper.get('[data-id="ai-access-quota-menu"]').trigger('click')
    expect(wrapper.get('[data-id="ai-access-join-basic"]').text()).toContain('Join a plan')
    await wrapper.get('[data-id="ai-access-join-basic"]').trigger('click')
    expect(wrapper.emitted('joinBasic')).toHaveLength(1)
    await wrapper.get('[data-id="ai-access-buy-tokens"]').trigger('click')
    expect(wrapper.emitted('buyTokens')).toHaveLength(1)
  })

  it('offers an upgrade and a token pack when a Basic member is out of quota', async () => {
    setCurrentUser(
      loggedIn({
        isVip: 1,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      }),
    )
    const wrapper = mount(AiAccessChoiceDialog, {
      props: { mode: 'quota' },
    })
    expect(wrapper.find('[data-id="ai-access-buy-tokens"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="ai-access-join-basic"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="ai-access-upgrade-pro"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="ai-access-configure-key"]').exists()).toBe(true)
    await wrapper.get('[data-id="ai-access-quota-menu"]').trigger('click')
    expect(wrapper.get('[data-id="ai-access-upgrade-pro"]').text()).toContain('Join a plan')
    await wrapper.get('[data-id="ai-access-upgrade-pro"]').trigger('click')
    expect(wrapper.emitted('upgradePro')).toHaveLength(1)
    await wrapper.get('[data-id="ai-access-buy-tokens"]').trigger('click')
    expect(wrapper.emitted('buyTokens')).toHaveLength(1)
  })

  it('offers only a token pack when a Pro user is out of quota', async () => {
    setCurrentUser(
      loggedIn({
        isVip: 1,
        planTier: 'pro',
        vipState: { purchasetype: 2, expired: false, serviceKind: 'pro' },
      }),
    )
    const wrapper = mount(AiAccessChoiceDialog, {
      props: { mode: 'quota' },
    })
    expect(wrapper.find('[data-id="ai-access-buy-tokens"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="ai-access-quota-menu"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="ai-access-join-basic"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="ai-access-upgrade-pro"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="ai-access-configure-key"]').exists()).toBe(true)
    await wrapper.get('[data-id="ai-access-buy-tokens"]').trigger('click')
    expect(wrapper.emitted('buyTokens')).toHaveLength(1)
  })

  it('offers share only after login when the reward can still be claimed', async () => {
    const loggedOut = mount(AiAccessChoiceDialog, {
      props: { mode: 'quota', showShareReward: true },
    })
    expect(loggedOut.find('[data-id="ai-access-share-reward"]').exists()).toBe(false)
    expect(loggedOut.find('[data-id="ai-access-quota-menu"]').exists()).toBe(false)

    setCurrentUser(loggedIn())
    const hidden = mount(AiAccessChoiceDialog, {
      props: { mode: 'quota' },
    })
    await hidden.get('[data-id="ai-access-quota-menu"]').trigger('click')
    expect(hidden.find('[data-id="ai-access-share-reward"]').exists()).toBe(false)

    const wrapper = mount(AiAccessChoiceDialog, {
      props: { mode: 'quota', showShareReward: true },
    })
    expect(wrapper.find('[data-id="ai-access-share-reward"]').exists()).toBe(false)
    await wrapper.get('[data-id="ai-access-quota-menu"]').trigger('click')
    expect(wrapper.find('[data-id="ai-access-share-reward"]').exists()).toBe(true)
    await wrapper.get('[data-id="ai-access-share-reward"]').trigger('click')
    expect(wrapper.emitted('shareReward')).toHaveLength(1)
    expect(wrapper.emitted('buyTokens')).toBeUndefined()
  })
})
