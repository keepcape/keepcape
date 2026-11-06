export type MenuFrame = {
  left: number
  top: number
  right: number
  bottom: number
}

export type MenuAnchorBox = {
  top: number
  right: number
  bottom: number
  left: number
}

export type PlacedResourceMenu = {
  top: number
  left: number
  openAbove: boolean
  maxWidth: number
  maxHeight?: number
}

export const placeResourceMenu = (
  anchor: MenuAnchorBox,
  size: { width: number; height: number },
  frame: MenuFrame,
  gap: number,
): PlacedResourceMenu => {
  const frameWidth = Math.max(0, frame.right - frame.left)
  const frameHeight = Math.max(0, frame.bottom - frame.top)
  const width = Math.min(Math.max(0, size.width), frameWidth)
  const height = Math.max(0, size.height)
  const preferredLeft = anchor.right - width
  const maxLeft = frame.left + Math.max(0, frameWidth - width)
  const left = Math.min(maxLeft, Math.max(frame.left, preferredLeft))
  const belowTop = anchor.bottom + gap
  const spaceBelow = frame.bottom - belowTop
  const spaceAbove = anchor.top - gap - frame.top

  if (height === 0 || height <= spaceBelow) {
    return { top: belowTop, left, openAbove: false, maxWidth: frameWidth }
  }
  if (height <= spaceAbove) {
    return {
      top: anchor.top - gap - height,
      left,
      openAbove: true,
      maxWidth: frameWidth,
    }
  }
  return {
    top: frame.top,
    left,
    openAbove: false,
    maxWidth: frameWidth,
    maxHeight: frameHeight,
  }
}
