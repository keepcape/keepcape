export const UNSTUCK_MAX_BLURB_CHARS = 1500

export const clipUnstuckBlurb = (text: string): string => {
  const trimmed = text.trim()
  if (trimmed.length <= UNSTUCK_MAX_BLURB_CHARS) {
    return trimmed
  }
  return trimmed.slice(0, UNSTUCK_MAX_BLURB_CHARS)
}
