import type { LocationFrom } from '@foxycape/core/kernal'
import type { ElementVisibleStatus } from './ITtsTextProvider'

const USER_LOCATION_FROM: LocationFrom[] = [
  'touch',
  'mouse',
  'keyboard',
  'wheel',
  'internal-link',
  'search',
  'mark',
  'toc',
  'drag',
]

/** Pause TTS follow when the user moved, including jumps that omitted `from`. */
export const shouldPauseTtsFollowOnProgress = (from?: LocationFrom): boolean => {
  if (!from) {
    return true
  }
  return USER_LOCATION_FROM.includes(from)
}

/** Where the user's viewport sits relative to the spoken highlight, in reading order. */
export type TtsUserToHighlight = 'before-highlight' | 'at-highlight' | 'after-highlight' | 'unknown'

export type AxisSpan = {
  start: number
  end: number
}

export const relationFromReadingSpans = (
  spoken: AxisSpan,
  viewport: AxisSpan,
): TtsUserToHighlight => {
  if (spoken.end <= spoken.start || viewport.end <= viewport.start) {
    return 'unknown'
  }
  if (viewport.end <= spoken.start) {
    return 'before-highlight'
  }
  if (viewport.start >= spoken.end) {
    return 'after-highlight'
  }
  return 'at-highlight'
}

export const projectReadingSpan = (
  box: { left: number; top: number; right: number; bottom: number },
  axis: 'x' | 'y',
  sign: 1 | -1,
): AxisSpan => {
  if (axis === 'y') {
    return sign === 1
      ? { start: box.top, end: box.bottom }
      : { start: -box.bottom, end: -box.top }
  }
  return sign === 1
    ? { start: box.left, end: box.right }
    : { start: -box.right, end: -box.left }
}

export const resolveFollowFromRelation = (
  relation: TtsUserToHighlight,
  fallback?: boolean,
): boolean => {
  if (relation === 'at-highlight') {
    return true
  }
  if (relation === 'before-highlight' || relation === 'after-highlight') {
    return false
  }
  return fallback ?? false
}

export const visibleFromRelation = (relation: TtsUserToHighlight): ElementVisibleStatus => {
  if (relation === 'at-highlight') {
    return 'visible'
  }
  if (relation === 'unknown') {
    return 'unknown'
  }
  return 'hidden'
}

export const shouldSyncTtsToLocation = (args: {
  allowSync: boolean
  forceSync: boolean
  relation: TtsUserToHighlight
}): boolean => {
  if (args.forceSync) {
    return true
  }
  if (args.relation === 'at-highlight') {
    return false
  }
  return args.allowSync && args.relation !== 'unknown'
}
