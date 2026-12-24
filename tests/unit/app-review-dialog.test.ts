import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import AppReviewDialog from '@/components/app-review/AppReviewDialog.vue'
import {
  APP_REVIEW_POPUP_DELAY_MS,
  APP_REVIEW_STATE_KEY,
  writeAppReviewState,
} from '@/app-review/appReviewState'
import { useHomeShellStore, useWorkspaceStore } from '@/stores'

const firstUsedAt = Date.now() - 10 * 86_400_000

const { hasHost, requestReview } = vi.hoisted(() => ({
  hasHost: vi.fn(() => true),
  requestReview: vi.fn(async () => undefined),
}))

const memoryLocalStorage = () => {
  const store = new Map<string, string>()
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value)
    },
    removeItem: (key: string) => {
      store.delete(key)
    },
  }
}

vi.mock('@/i18n', () => ({
  useLocale: () => ({
    t: (_key: string, fallback: string) => fallback,
  }),
}))

vi.mock('@/hostContext', () => ({
  hasHostContext: () => hasHost(),
  getHostContext: () => ({
    settings: { firstUsedAt },
    appConfig: { store: { reviewUrl: 'https://example.com/review' } },
    requestReview,
  }),
}))

vi.mock('@/app-review/requestAppReview', async () => {
  const actual = await vi.importActual<typeof import('@/app-review/requestAppReview')>(
    '@/app-review/requestAppReview',
  )
  return {
    ...actual,
    canRequestAppReview: () => true,
    requestAppReview: requestReview,
  }
})

const mountDialog = () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const wrapper = mount(AppReviewDialog, {
    global: {
      plugins: [pinia],
    },
  })
  return { wrapper, homeShell: useHomeShellStore(pinia), workspace: useWorkspaceStore(pinia) }
}

describe('AppReviewDialog', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('localStorage', memoryLocalStorage())
    hasHost.mockReturnValue(true)
    requestReview.mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    hasHost.mockReset()
    requestReview.mockReset()
  })

  it('auto-prompts on home after the first eligible day', async () => {
    const { homeShell } = mountDialog()
    expect(document.querySelector('[data-id="app-review-dialog"]')).toBeFalsy()
    await vi.advanceTimersByTimeAsync(APP_REVIEW_POPUP_DELAY_MS)
    await flushPromises()
    expect(homeShell.moreDialog).toBe('appReview')
    expect(document.querySelector('[data-id="app-review-go"]')).toBeTruthy()
    expect(document.querySelector('[data-id="app-review-already"]')).toBeFalsy()
  })

  it('shows I already rated only after the user has clicked Rate now', async () => {
    writeAppReviewState({
      hasReviewed: false,
      hasClickedGoReview: true,
      promptCount: 1,
      lastPromptAt: Date.now(),
    })
    const { homeShell } = mountDialog()
    homeShell.openMoreDialog('appReview')
    await nextTick()
    await flushPromises()
    expect(document.querySelector('[data-id="app-review-go"]')).toBeTruthy()
    expect(document.querySelector('[data-id="app-review-already"]')).toBeTruthy()
  })

  it('marks reviewed and closes when I already rated is clicked', async () => {
    writeAppReviewState({
      hasReviewed: false,
      hasClickedGoReview: true,
      promptCount: 1,
      lastPromptAt: Date.now(),
    })
    const { homeShell } = mountDialog()
    homeShell.openMoreDialog('appReview')
    await nextTick()
    await flushPromises()
    document.querySelector<HTMLButtonElement>('[data-id="app-review-already"]')?.click()
    await nextTick()
    expect(homeShell.moreDialog).toBeNull()
    expect(JSON.parse(localStorage.getItem(APP_REVIEW_STATE_KEY) ?? '{}').hasReviewed).toBe(true)
  })

  it('waits while another dialog is open', async () => {
    const { homeShell } = mountDialog()
    homeShell.openChangelog()
    await vi.advanceTimersByTimeAsync(APP_REVIEW_POPUP_DELAY_MS)
    await flushPromises()
    expect(homeShell.moreDialog).toBeNull()
    homeShell.closeChangelog()
    await nextTick()
    await flushPromises()
    expect(homeShell.moreDialog).toBe('appReview')
  })
})
