export const APP_REVIEW_STATE_KEY = 'keepcape.appReview.state'

export const APP_REVIEW_DAY_MS = 86_400_000
export const APP_REVIEW_FIRST_PROMPT_DAYS = 7
export const APP_REVIEW_SECOND_PROMPT_DAYS = 15
export const APP_REVIEW_REPEAT_DAYS = 30
export const APP_REVIEW_POPUP_DELAY_MS = 1000

export type AppReviewState = {
  hasReviewed: boolean
  hasClickedGoReview: boolean
  promptCount: number
  lastPromptAt?: number
}

export const DEFAULT_APP_REVIEW_STATE: AppReviewState = {
  hasReviewed: false,
  hasClickedGoReview: false,
  promptCount: 0,
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value != null && !Array.isArray(value)

const toBoolean = (value: unknown) => value === true

const toCount = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0
  }
  return Math.floor(value)
}

const toTimestamp = (value: unknown) => {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    return undefined
  }
  return value
}

export const normalizeAppReviewState = (value: unknown): AppReviewState => {
  if (!isRecord(value)) {
    return { ...DEFAULT_APP_REVIEW_STATE }
  }
  return {
    hasReviewed: toBoolean(value.hasReviewed),
    hasClickedGoReview: toBoolean(value.hasClickedGoReview),
    promptCount: toCount(value.promptCount),
    lastPromptAt: toTimestamp(value.lastPromptAt),
  }
}

export const readAppReviewState = (): AppReviewState => {
  if (typeof localStorage === 'undefined') {
    return { ...DEFAULT_APP_REVIEW_STATE }
  }
  try {
    const raw = localStorage.getItem(APP_REVIEW_STATE_KEY)
    if (!raw) {
      return { ...DEFAULT_APP_REVIEW_STATE }
    }
    return normalizeAppReviewState(JSON.parse(raw) as unknown)
  } catch {
    return { ...DEFAULT_APP_REVIEW_STATE }
  }
}

export const writeAppReviewState = (state: AppReviewState) => {
  if (typeof localStorage === 'undefined') {
    return state
  }
  try {
    localStorage.setItem(APP_REVIEW_STATE_KEY, JSON.stringify(state))
  } catch {
    // ignore quota / private-mode failures
  }
  return state
}

export const daysSinceFirstUsed = (firstUsedAt: number, now: number) =>
  Math.floor((now - firstUsedAt) / APP_REVIEW_DAY_MS)

export const shouldAutoPrompt = (input: {
  state: AppReviewState
  firstUsedAt?: number
  now?: number
}) => {
  if (input.state.hasReviewed) {
    return false
  }
  const firstUsedAt = input.firstUsedAt
  if (firstUsedAt == null || !Number.isFinite(firstUsedAt) || firstUsedAt <= 0) {
    return false
  }
  const now = input.now ?? Date.now()
  const days = daysSinceFirstUsed(firstUsedAt, now)
  if (days < APP_REVIEW_FIRST_PROMPT_DAYS) {
    return false
  }
  if (input.state.promptCount === 0) {
    return true
  }
  if (input.state.promptCount === 1) {
    return days >= APP_REVIEW_SECOND_PROMPT_DAYS
  }
  const lastPromptAt = input.state.lastPromptAt
  if (lastPromptAt == null) {
    return true
  }
  return now - lastPromptAt >= APP_REVIEW_REPEAT_DAYS * APP_REVIEW_DAY_MS
}

export const markPromptShown = (now = Date.now()) => {
  const state = readAppReviewState()
  return writeAppReviewState({
    ...state,
    promptCount: state.promptCount + 1,
    lastPromptAt: now,
  })
}

export const markClickedGoReview = () => {
  const state = readAppReviewState()
  return writeAppReviewState({
    ...state,
    hasClickedGoReview: true,
  })
}

export const markReviewed = () => {
  const state = readAppReviewState()
  return writeAppReviewState({
    ...state,
    hasReviewed: true,
  })
}

export const canShowAlreadyReviewedButton = (state: AppReviewState) =>
  state.hasClickedGoReview && !state.hasReviewed
