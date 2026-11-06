export const SWIPE_AXIS_LOCK_PX = 12
export const SWIPE_FLICK_MIN_DISTANCE_PX = 30
export const SWIPE_FLICK_MIN_SPEED = 0.3

export type SwipeCommitInput = {
  distance: number
  durationMs: number
  viewportLength: number
  minFlickDistance?: number
  minFlickSpeed?: number
}

export const shouldCommitSwipe = (input: SwipeCommitInput) => {
  const distance = Math.abs(input.distance)
  const durationMs = Math.max(1, input.durationMs)
  const speed = distance / durationMs
  const minFlickDistance = input.minFlickDistance ?? SWIPE_FLICK_MIN_DISTANCE_PX
  const minFlickSpeed = input.minFlickSpeed ?? SWIPE_FLICK_MIN_SPEED
  return (
    (speed > minFlickSpeed && distance > minFlickDistance) ||
    distance > input.viewportLength / 4
  )
}
