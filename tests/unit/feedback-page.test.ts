import { flushPromises, mount } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import FeedbackPage from '@/components/user-center/FeedbackPage.vue'
import { setHostContext } from '@/hostContext'
import { setCurrentUser, type User } from '../testUserSession'

const post = vi.fn()

const mountFeedback = () => {
  const pinia = createPinia()
  return mount(FeedbackPage, {
    global: {
      plugins: [pinia],
    },
  })
}

describe('FeedbackPage', () => {
  afterEach(() => {
    setCurrentUser(undefined)
    setHostContext(undefined as never)
    post.mockReset()
  })

  it('shows contact channels and keeps empty submit disabled', async () => {
    const wrapper = mountFeedback()
    expect(wrapper.find('[data-id="user-center-feedback-channel-github"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-feedback-channel-x"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-feedback-channel-email"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-feedback-channel-qq"]').exists()).toBe(true)
    expect(wrapper.find('[data-id="user-center-feedback-channel-qq"]').text()).toContain('Join answer: Keepcape')
    const submit = wrapper.get('[data-id="user-center-feedback-submit"]')
    expect((submit.element as HTMLButtonElement).disabled).toBe(true)
    await wrapper.get('[data-id="user-center-feedback-content"]').setValue('   ')
    expect((submit.element as HTMLButtonElement).disabled).toBe(true)
  })

  it('prefills contact from the signed-in email and submits the create API', async () => {
    post.mockResolvedValue({ success: true, data: 12 })
    setHostContext({
      apiClient: { post },
    } as never)
    const future = new Date(Date.now() + 60_000)
    setCurrentUser({
      accessToken: 'tok',
      accessTokenExpirationTime: future,
      refreshToken: 'ref',
      refreshTokenExpirationTime: future,
      email: 'reader@example.com',
    } as User)
    const wrapper = mountFeedback()
    await nextTick()
    expect((wrapper.get('[data-id="user-center-feedback-contact"]').element as HTMLInputElement).value).toBe(
      'reader@example.com',
    )
    await wrapper.get('[data-id="user-center-feedback-content"]').setValue('The search is slow')
    await wrapper.get('[data-id="user-center-feedback-form"] form').trigger('submit')
    await flushPromises()
    expect(post).toHaveBeenCalledWith(
      '/reader/feedback/create',
      {
        dataJson: JSON.stringify({
          content: 'The search is slow',
          contact: 'reader@example.com',
        }),
      },
      true,
    )
    expect(wrapper.find('[data-id="user-center-feedback-content"]').exists()).toBe(false)
    expect(wrapper.get('[data-id="user-center-feedback-thanks"]').text()).toContain(
      'Thank you for your feedback.',
    )
    await wrapper.get('[data-id="user-center-feedback-continue"]').trigger('click')
    await nextTick()
    expect((wrapper.get('[data-id="user-center-feedback-content"]').element as HTMLTextAreaElement).value).toBe('')
    expect((wrapper.get('[data-id="user-center-feedback-contact"]').element as HTMLInputElement).value).toBe(
      'reader@example.com',
    )
  })
})
