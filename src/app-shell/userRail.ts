export const USER_RAIL_WIDTH = 300
export const USER_RAIL_PINNED_MIN_WIDTH = 180
export const USER_RAIL_OVERLAY_MIN_WIDTH = 300
export const USER_RAIL_MIN_WIDTH = USER_RAIL_PINNED_MIN_WIDTH
export const USER_RAIL_MAX_WIDTH = 400
export const USER_RAIL_MAX_WIDTH_RATIO = 0.4

export const clampUserRailWidth = (
  width: number,
  shellWidth = 0,
  minWidth = USER_RAIL_PINNED_MIN_WIDTH,
) => {
  const shellMax = shellWidth > 0 ? shellWidth * USER_RAIL_MAX_WIDTH_RATIO : USER_RAIL_MAX_WIDTH
  const max = Math.max(minWidth, Math.min(USER_RAIL_MAX_WIDTH, shellMax))
  if (!Number.isFinite(width)) {
    return USER_RAIL_WIDTH
  }
  return Math.min(max, Math.max(minWidth, width))
}
