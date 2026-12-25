export const PATTERN_LOCK_SIZE = 300
export const PATTERN_LOCK_GAP = 100
export const PATTERN_LOCK_OFFSET = 50
export const PATTERN_LOCK_HIT = 32
export const PATTERN_LOCK_SAMPLE_STEP = 8

export type PatternLockPoint = {
  index: number
  x: number
  y: number
}

export type PatternLockCoord = {
  x: number
  y: number
}

export const patternLockPoints = (): PatternLockPoint[] =>
  [0, 1, 2, 3, 4, 5, 6, 7, 8].map((index) => ({
    index,
    x: PATTERN_LOCK_OFFSET + (index % 3) * PATTERN_LOCK_GAP,
    y: PATTERN_LOCK_OFFSET + Math.floor(index / 3) * PATTERN_LOCK_GAP,
  }))

export const hitPatternIndex = (
  points: readonly PatternLockPoint[],
  x: number,
  y: number,
  hitRadius = PATTERN_LOCK_HIT,
) => points.find((point) => Math.hypot(point.x - x, point.y - y) <= hitRadius)?.index

export const collectPatternHits = (
  points: readonly PatternLockPoint[],
  from: PatternLockCoord | null,
  to: PatternLockCoord,
  selected: readonly number[],
  hitRadius = PATTERN_LOCK_HIT,
  sampleStep = PATTERN_LOCK_SAMPLE_STEP,
) => {
  const next = [...selected]
  const consider = (x: number, y: number) => {
    const index = hitPatternIndex(points, x, y, hitRadius)
    if (index === undefined || next.includes(index)) {
      return
    }
    next.push(index)
  }

  if (!from) {
    consider(to.x, to.y)
    return next
  }

  const dx = to.x - from.x
  const dy = to.y - from.y
  const distance = Math.hypot(dx, dy)
  const steps = Math.max(1, Math.ceil(distance / sampleStep))
  for (let step = 1; step <= steps; step += 1) {
    const t = step / steps
    consider(from.x + dx * t, from.y + dy * t)
  }
  return next
}
