import type { MarkStyle, MarkStyleName } from '@/services/mark/types'
import { straightBackground, wavyBackground, withAlpha } from '@/services/mark/markStyles'
import { DEFAULT_MARK_COLORS } from './PdfMarkConstants'

export const buildMarkStylesCss = (): string => {
  const wavy = DEFAULT_MARK_COLORS.wavy_line
  const underline = withAlpha(DEFAULT_MARK_COLORS.underline_straight, 0.6)
  // Scope drawline look to overlay masks only — bare `.underline_straight` etc. must not
  // leak into mark-list text (which uses the same styleName as a class).
  const m = '.keepcape-pdf-mark-mask'
  return [
    // Layer / mask: content-box so padding offsets extend outside geometry (match original)
    '.keepcape-pdf-mark-layer{position:absolute;left:0;top:0;pointer-events:none;z-index:3;overflow:visible;}',
    `${m}{position:absolute;pointer-events:auto;cursor:pointer;box-sizing:content-box;border:0 !important;background-color:transparent;}`,

    // mark_pen (horizontal)
    `${m}.mark_pen{background-color:rgba(255,255,0,0.27);padding-block:2px !important;border-radius:0 !important;}`,
    `${m}.mark_pen:first-of-type{border-start-start-radius:3px !important;border-end-start-radius:3px !important;}`,
    `${m}.mark_pen:last-of-type{border-start-end-radius:3px !important;border-end-end-radius:3px !important;}`,

    // wavy_line — physical padding follows rotated ink edge (not doc RTL)
    `${m}.wavy_line{background-image:${wavyBackground(wavy)};background-size:9px 4px !important;background-position:0 100% !important;background-repeat:repeat-x !important;padding:0 !important;padding-block-end:4px !important;}`,
    `${m}.wavy_line-horizontal-bt{background-image:${wavyBackground(wavy, 'horizontal-bt')};background-size:9px 4px !important;background-position:0 0 !important;background-repeat:repeat-x !important;padding:0 !important;padding-block-start:4px !important;}`,
    `${m}.wavy_line-vertical-lr{background-image:${wavyBackground(wavy, 'vertical-lr')};background-size:4px 9px !important;background-position:100% 0 !important;background-repeat:repeat-y !important;padding:0 !important;padding-right:4px !important;}`,
    `${m}.wavy_line-vertical-rl{background-image:${wavyBackground(wavy, 'vertical-rl')};background-size:4px 9px !important;background-position:0 100% !important;background-repeat:repeat-y !important;padding:0 !important;padding-left:4px !important;}`,

    // underline_straight — SVG tile (~1.5px), no CSS border
    `${m}.underline_straight{background-image:${straightBackground(underline)};background-size:9px 3px !important;background-position:0 100% !important;background-repeat:repeat-x !important;padding:0 !important;padding-block-end:3px !important;}`,
    `${m}.underline_straight-horizontal-bt{background-image:${straightBackground(underline, 'horizontal-bt')};background-size:9px 3px !important;background-position:0 0 !important;background-repeat:repeat-x !important;padding:0 !important;padding-block-start:3px !important;}`,
    `${m}.underline_straight-vertical-lr{background-image:${straightBackground(underline, 'vertical-lr')};background-size:3px 9px !important;background-position:100% 0 !important;background-repeat:repeat-y !important;padding:0 !important;padding-right:3px !important;}`,
    `${m}.underline_straight-vertical-rl{background-image:${straightBackground(underline, 'vertical-rl')};background-size:3px 9px !important;background-position:0 100% !important;background-repeat:repeat-y !important;padding:0 !important;padding-left:3px !important;}`,
  ].join('')
}

export const getDefaultMarkStyles = (): MarkStyle[] => {
  const items: Array<{
    styleName: MarkStyleName
    displayTextKey: string
    defaultDisplayText: string
    order: number
  }> = [
    {
      styleName: 'mark_pen',
      displayTextKey: 'mark_style_mark_pen',
      defaultDisplayText: 'Highlighter',
      order: 0,
    },
    {
      styleName: 'wavy_line',
      displayTextKey: 'mark_style_wavy_line',
      defaultDisplayText: 'Wavy',
      order: 1,
    },
    {
      styleName: 'underline_straight',
      displayTextKey: 'mark_style_underline',
      defaultDisplayText: 'Underline',
      order: 2,
    },
  ]
  return items.map((item) => ({
    markType: 'drawline',
    styleName: item.styleName,
    classValue: '',
    displayColor: DEFAULT_MARK_COLORS[item.styleName],
    defaultColor: DEFAULT_MARK_COLORS[item.styleName],
    displayTextKey: item.displayTextKey,
    defaultDisplayText: item.defaultDisplayText,
    order: item.order,
  }))
}
