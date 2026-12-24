import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it } from 'vitest'
import { setCurrentUser } from '../testUserSession'
import type { User } from '@/user/types'
import StorageFullDialog from '@/components/user-center/plans/StorageFullDialog.vue'

const user = (overrides: Partial<User> = {}): User =>
  ({
    currentFileLength: 100,
    maxFileLength: 100,
    ...overrides,
  }) as User

describe('StorageFullDialog', () => {
  afterEach(() => {
    setCurrentUser(undefined)
  })

  it('sends free users to Basic', async () => {
    setCurrentUser(user({ isVip: 0 }))
    const wrapper = mount(StorageFullDialog)
    expect(wrapper.attributes('data-action')).toBe('join')
    expect(wrapper.find('[data-id="storage-full-join"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="storage-full-upgrade"]').exists()).toBe(false)
    await wrapper.get('[data-id="storage-full-join"]').trigger('click')
    expect(wrapper.emitted('join')).toHaveLength(1)
  })

  it('offers a Pro upgrade to Basic subscribers', async () => {
    setCurrentUser(
      user({
        isVip: 1,
        vipState: { purchasetype: 2, expired: false, serviceKind: 'basic' },
      }),
    )
    const wrapper = mount(StorageFullDialog)
    expect(wrapper.attributes('data-action')).toBe('upgrade')
    expect(wrapper.find('[data-id="storage-full-upgrade"]').exists()).toBe(true)
    expect(wrapper.get('[data-id="storage-full-upgrade"]').text()).toContain('Get Pro')
    await wrapper.get('[data-id="storage-full-upgrade"]').trigger('click')
    expect(wrapper.emitted('upgrade')).toHaveLength(1)
  })

  it('only explains freeing space for Pro subscribers', () => {
    setCurrentUser(
      user({
        isVip: 1,
        planTier: 'pro',
        vipState: { purchasetype: 2, expired: false, serviceKind: 'pro' },
      }),
    )
    const wrapper = mount(StorageFullDialog)
    expect(wrapper.attributes('data-action')).toBe('freeSpace')
    expect(wrapper.find('[data-id="storage-full-join"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="storage-full-upgrade"]').exists()).toBe(false)
    expect(wrapper.find('[data-id="storage-full-close"]').exists()).toBe(true)
  })
})
