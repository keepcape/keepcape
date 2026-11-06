export type CloudPickerFollowUp = 'open' | 'authorized' | 'auth-failed'

/** A stored netdisk token can open the picker. A token gained in this click waits for the next click. */
export const cloudPickerFollowUp = (input: {
  storedAccessToken: string
  justAuthorized: boolean
}): CloudPickerFollowUp => {
  if (input.storedAccessToken.trim()) {
    return 'open'
  }
  if (input.justAuthorized) {
    return 'authorized'
  }
  return 'auth-failed'
}
