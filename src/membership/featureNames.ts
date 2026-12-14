export const MemberFeatures = {
  Tts: 'tts',
  Translate: 'translate',
  AI: 'ai',
} as const

export type MemberFeatureName = (typeof MemberFeatures)[keyof typeof MemberFeatures]

/** One row in the trial table. Not a member feature. */
export const MEMBER_TRIAL_PROMPT_KEY = '__prompt__'

export const MEMBER_TRIAL_DAYS = 7

export const MEMBER_TRIAL_MS = MEMBER_TRIAL_DAYS * 24 * 60 * 60 * 1000
