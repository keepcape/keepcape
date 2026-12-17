/** Full-screen transition length. Clears the Harmony floors: 200 / 250 / 300 ms. */
export const PAGE_TRANSITION_MS = 350

export const pageTransitionDuration = () => {
  if (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  ) {
    return 0
  }
  return PAGE_TRANSITION_MS
}

/** Keep the reader mounted a few frames longer than the slide, so the shelf can paint first. */
export const pageExitHoldMs = () => {
  const duration = pageTransitionDuration()
  return duration === 0 ? 0 : duration + 48
}
