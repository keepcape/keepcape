import { migratePrefKey } from '@/lib/prefKeys'

export const COMPACT_BREAKPOINT = 768
export const DEFAULT_PANEL_WIDTH = 280
export const MIN_PANEL_WIDTH = 200
export const MAX_PANEL_WIDTH_RATIO = 0.5
export const LEFT_PANEL_WIDTH_KEY = migratePrefKey(
  'foxycape.reader.leftPanelWidth',
  'keepcape.reader.leftPanelWidth',
)
export const RIGHT_PANEL_WIDTH_KEY = migratePrefKey(
  'foxycape.reader.rightPanelWidth',
  'keepcape.reader.rightPanelWidth',
)

export const HEADER_BAR_PX = 44
export const FOOTER_BAR_PX = 30
export const COMPACT_TOP_MENU_PX = 48
export const COMPACT_BOTTOM_MENU_PX = 64
export const FLOAT_MENU_TOGGLE_MS = 100

export const FLIP_PREV_CLASS = 'reader-goto-previous-page'
export const FLIP_NEXT_CLASS = 'reader-goto-next-page'
export const FLIPPING_PAGE_ATTR = 'data-keepcape-flipping-page'

export const ANCHOR_SELECTOR = 'a,[data-wr-footernote]'
