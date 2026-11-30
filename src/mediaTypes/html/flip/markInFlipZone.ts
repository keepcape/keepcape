export type FlipZoneSpan = {
  left: number
  right: number
}

const FLIP_ZONE_SLOP_PX = 1

/** True when every non-empty span sits wholly in the left or right flip zone. */
export const rectsLieEntirelyInFlipZones = (
  spans: FlipZoneSpan[],
  containerWidth: number,
  distance: number,
): boolean => {
  if (containerWidth <= 0 || distance <= 0) {
    return false
  }
  const visible = spans.filter((span) => span.right - span.left > 0)
  if (visible.length === 0) {
    return false
  }
  const rightStart = containerWidth - distance
  return visible.every((span) => {
    const inLeft = span.right <= distance + FLIP_ZONE_SLOP_PX
    const inRight = span.left >= rightStart - FLIP_ZONE_SLOP_PX
    return inLeft || inRight
  })
}
