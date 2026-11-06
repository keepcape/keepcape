export type TranslateDocPriority = {
  tier: number
  distance: number
}

/**
 * Rank a spine document against the current visible span.
 * Lower tier and distance are translated first:
 * 0 visible, 1 after the span (nearest first), 2 before the span (nearest first).
 */
export const rankTranslateDocument = (
  index: number,
  firstVisibleIndex: number,
  lastVisibleIndex: number,
): TranslateDocPriority => {
  if (index < 0 || firstVisibleIndex < 0 || lastVisibleIndex < 0) {
    return { tier: 3, distance: Number.MAX_SAFE_INTEGER }
  }
  if (index >= firstVisibleIndex && index <= lastVisibleIndex) {
    return { tier: 0, distance: index - firstVisibleIndex }
  }
  if (index > lastVisibleIndex) {
    return { tier: 1, distance: index - lastVisibleIndex }
  }
  return { tier: 2, distance: firstVisibleIndex - index }
}

export const compareTranslateDocPriority = (
  left: TranslateDocPriority & { enqueuedAt: number },
  right: TranslateDocPriority & { enqueuedAt: number },
): number => {
  if (left.tier !== right.tier) {
    return left.tier - right.tier
  }
  if (left.distance !== right.distance) {
    return left.distance - right.distance
  }
  return left.enqueuedAt - right.enqueuedAt
}

/** Interrupt only when a pending job sits in a strictly higher tier. */
export const shouldPreemptTranslateJob = (
  running: TranslateDocPriority,
  pending: TranslateDocPriority,
): boolean => pending.tier < running.tier
