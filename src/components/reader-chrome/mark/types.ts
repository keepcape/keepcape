export type {
  MarkReadingFont,
  MarkToolbarAnchor,
  MarkToolbarMedia,
} from '@/services/mark/MarkToolbarMedia'

export const MARK_TOOLBAR_OVERLAY_ATTR = 'data-mark-toolbar-overlay'
export const MARK_TOOLBAR_SCROLL_ATTR = 'data-mark-toolbar-scroll'

export type MarkToolbarActionLabels = {
  copyDesc: () => string
  markPen: () => string
  wavy: () => string
  underline: () => string
  delete: () => string
  note: () => string
  translate: () => string
  askAi: () => string
  ttsFromHere: () => string
  explainPassage: () => string
  lookupWord: () => string
}
