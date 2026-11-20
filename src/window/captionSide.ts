import type { CaptionSide } from '@/window/IAppWindow'
import type { BookTextDirection } from '@/components/reader-chrome/textDirection'

export type { CaptionSide }

export const captionRowDirection = (side: CaptionSide): BookTextDirection =>
  side === 'right' ? 'rtl' : 'ltr'

/**
 * Column whose outer edge is the traffic-light corner.
 * A right-to-left app lays the first column on the right.
 */
export const isWindowCaptionColumn = (
  columnId: string | undefined,
  columnIds: readonly string[],
  captionSide: CaptionSide,
  appDir: BookTextDirection,
): boolean => {
  if (!columnId || columnIds.length === 0) {
    return false
  }
  const captionIsOnStart = (captionSide === 'left') === (appDir !== 'rtl')
  const targetId = captionIsOnStart ? columnIds[0] : columnIds[columnIds.length - 1]
  return targetId === columnId
}

/**
 * The tab rail is pinned to inline-start, so it meets the traffic lights
 * only when that start edge is the caption corner.
 */
export const sidebarMeetsCaption = (
  columnId: string | undefined,
  columnIds: readonly string[],
  captionSide: CaptionSide,
  appDir: BookTextDirection,
): boolean => {
  if (!columnId || columnIds[0] !== columnId) {
    return false
  }
  const startSide: CaptionSide = appDir === 'rtl' ? 'right' : 'left'
  return captionSide === startSide
}
