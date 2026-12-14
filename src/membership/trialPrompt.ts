import { ref } from 'vue'

export const memberTrialPromptOpen = ref(false)

let pending: Promise<void> | null = null
let resolvePending: (() => void) | undefined

/** Resolves when the user confirms or dismisses the one-time trial notice. */
export const requestMemberTrialPrompt = (): Promise<void> => {
  if (pending) {
    return pending
  }
  pending = new Promise<void>((resolve) => {
    resolvePending = resolve
    memberTrialPromptOpen.value = true
  })
  return pending
}

export const settleMemberTrialPrompt = (): void => {
  memberTrialPromptOpen.value = false
  const resolve = resolvePending
  resolvePending = undefined
  pending = null
  resolve?.()
}
