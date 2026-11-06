import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  APP_REVIEW_DAY_MS,
  APP_REVIEW_STATE_KEY,
  canShowAlreadyReviewedButton,
  markClickedGoReview,
  markPromptShown,
  markReviewed,
  normalizeAppReviewState,
  readAppReviewState,
  shouldAutoPrompt,
  writeAppReviewState,
} from '@/app-review/appReviewState'

const DAY = APP_REVIEW_DAY_MS
const firstUsedAt = 1_700_000_000_000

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

beforeEach(() => {
  vi.stubGlobal('localStorage', memoryLocalStorage())
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('normalizeAppReviewState', () => {
  it('falls back to empty state for invalid values', () => {
    expect(normalizeAppReviewState(null)).toEqual({
      hasReviewed: false,
      hasClickedGoReview: false,
      promptCount: 0,
    })
    expect(normalizeAppReviewState({ promptCount: -2, hasReviewed: 'yes' })).toEqual({
      hasReviewed: false,
      hasClickedGoReview: false,
      promptCount: 0,
    })
  })
})

describe('shouldAutoPrompt', () => {
  it('does not prompt before day 7', () => {
    const state = readAppReviewState()
    expect(shouldAutoPrompt({ state, firstUsedAt, now: firstUsedAt })).toBe(false)
    expect(shouldAutoPrompt({ state, firstUsedAt, now: firstUsedAt + 6 * DAY })).toBe(false)
  })

  it('prompts once on day 7', () => {
    const state = readAppReviewState()
    expect(shouldAutoPrompt({ state, firstUsedAt, now: firstUsedAt + 7 * DAY })).toBe(true)
  })

  it('waits until day 15 for the second prompt', () => {
    const state = { ...readAppReviewState(), promptCount: 1, lastPromptAt: firstUsedAt + 7 * DAY }
    expect(shouldAutoPrompt({ state, firstUsedAt, now: firstUsedAt + 10 * DAY })).toBe(false)
    expect(shouldAutoPrompt({ state, firstUsedAt, now: firstUsedAt + 15 * DAY })).toBe(true)
  })

  it('repeats every 30 days after the second prompt', () => {
    const lastPromptAt = firstUsedAt + 15 * DAY
    const state = { ...readAppReviewState(), promptCount: 2, lastPromptAt }
    expect(shouldAutoPrompt({ state, firstUsedAt, now: lastPromptAt + 29 * DAY })).toBe(false)
    expect(shouldAutoPrompt({ state, firstUsedAt, now: lastPromptAt + 30 * DAY })).toBe(true)
  })

  it('only records one prompt per launch; the next launch follows the next slot', () => {
    const state = readAppReviewState()
    expect(shouldAutoPrompt({ state, firstUsedAt, now: firstUsedAt + 40 * DAY })).toBe(true)
    const afterFirst = { ...state, promptCount: 1, lastPromptAt: firstUsedAt + 40 * DAY }
    expect(shouldAutoPrompt({ state: afterFirst, firstUsedAt, now: firstUsedAt + 40 * DAY })).toBe(
      true,
    )
  })

  it('stops after the user marks the app as reviewed', () => {
    const state = {
      hasReviewed: true,
      hasClickedGoReview: true,
      promptCount: 0,
    }
    expect(shouldAutoPrompt({ state, firstUsedAt, now: firstUsedAt + 40 * DAY })).toBe(false)
  })

  it('does not prompt without firstUsedAt', () => {
    expect(shouldAutoPrompt({ state: readAppReviewState(), now: firstUsedAt + 7 * DAY })).toBe(false)
  })
})

describe('app review persistence', () => {
  it('persists prompt, go-review, and reviewed flags', () => {
    const shown = markPromptShown(firstUsedAt + 7 * DAY)
    expect(shown.promptCount).toBe(1)
    expect(shown.lastPromptAt).toBe(firstUsedAt + 7 * DAY)
    expect(readAppReviewState().promptCount).toBe(1)

    const clicked = markClickedGoReview()
    expect(clicked.hasClickedGoReview).toBe(true)
    expect(canShowAlreadyReviewedButton(clicked)).toBe(true)

    const reviewed = markReviewed()
    expect(reviewed.hasReviewed).toBe(true)
    expect(canShowAlreadyReviewedButton(reviewed)).toBe(false)
  })

  it('round-trips written state', () => {
    writeAppReviewState({
      hasReviewed: false,
      hasClickedGoReview: true,
      promptCount: 2,
      lastPromptAt: 99,
    })
    expect(readAppReviewState()).toEqual({
      hasReviewed: false,
      hasClickedGoReview: true,
      promptCount: 2,
      lastPromptAt: 99,
    })
  })
})
