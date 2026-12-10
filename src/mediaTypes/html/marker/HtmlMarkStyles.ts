import type { MarkStyle, MarkStyleName } from '@/services/mark/types'
import { straightBackground, wavyBackground } from '@/services/mark/markStyles'
import {
  DEFAULT_HTML_MARK_COLORS,
  HTML_GOTO_ANIMATION_CLASS,
  HTML_GOTO_ANIMATION_MS,
  HTML_MARK_MASK_CLASS,
} from './HtmlMarkConstants'

const m = `.${HTML_MARK_MASK_CLASS}`

export const buildHtmlMarkStylesCss = (): string => {
  const wavy = DEFAULT_HTML_MARK_COLORS.wavy_line
  const underline = DEFAULT_HTML_MARK_COLORS.underline_straight
  return [
    '.keepcape-html-content--relative{position:relative;}',
    '.keepcape-html-mark-layer{position:fixed;left:0;top:0;pointer-events:none;z-index:3;overflow:visible;column-span:all;contain:layout style;}',
    `${m}{position:absolute !important;pointer-events:none !important;box-sizing:content-box !important;border:0 !important;background-color:transparent;margin-block: 0 !important;}`,
    `${m}.mark_pen{background-color:rgba(255,255,0,0.27);padding-block:2px !important;}`,
    `${m}.wavy_line{background-image:${wavyBackground(wavy)};background-size:9px 4px !important;background-position:0 100% !important;background-repeat:repeat-x !important;padding-block-end:4px !important;}`,
    `${m}.wavy_line-vertical-lr{background-image:${wavyBackground(wavy, 'vertical-lr')};background-size:4px 9px !important;background-position:100% 0 !important;background-repeat:repeat-y !important;padding-right:4px !important;}`,
    `${m}.wavy_line-vertical-rl{background-image:${wavyBackground(wavy, 'vertical-rl')};background-size:4px 9px !important;background-position:0 100% !important;background-repeat:repeat-y !important;padding-left:4px !important;}`,
    `${m}.underline_straight{background-image:${straightBackground(underline)};background-size:9px 3px !important;background-position:0 100% !important;background-repeat:repeat-x !important;padding-block-end:3px !important;}`,
    `${m}.underline_straight-vertical-lr{background-image:${straightBackground(underline, 'vertical-lr')};background-size:3px 9px !important;background-position:100% 0 !important;background-repeat:repeat-y !important;padding-right:3px !important;}`,
    `${m}.underline_straight-vertical-rl{background-image:${straightBackground(underline, 'vertical-rl')};background-size:3px 9px !important;background-position:0 100% !important;background-repeat:repeat-y !important;padding-left:3px !important;}`,
    `${m}.bookmark{border-bottom:2px solid ${DEFAULT_HTML_MARK_COLORS.bookmark};}`,
    `${m}.note{border-bottom:1px dashed ${DEFAULT_HTML_MARK_COLORS.note};}`,
    `.${HTML_GOTO_ANIMATION_CLASS}{animation:keepcape-html-goto-bg ${HTML_GOTO_ANIMATION_MS}ms ease-in-out;}`,
    '@keyframes keepcape-html-goto-bg{0%,100%{background-color:transparent;box-shadow:none;}40%,60%{background-color:rgba(255,196,0,0.35);box-shadow:0 0 0 3px rgba(255,196,0,0.55);}}',
    '.keepcape-html-search-layer{position:fixed;left:0;top:0;pointer-events:none;z-index:4;overflow:visible;column-span:all;contain:layout style;}',
    '.keepcape-html-search-hit{position:absolute !important;pointer-events:none !important;box-sizing:content-box !important;border:0 !important;margin-block:0 !important;padding-block:2px !important;background:rgba(255,212,0,0.45);border-radius:2px;}',
    '.keepcape-html-search-hit-active{background:rgba(255,140,0,0.65);}',
  ].join('')
}

export const getDefaultHtmlMarkStyles = (): MarkStyle[] => {
  const items: Array<{ styleName: MarkStyleName; defaultDisplayText: string; order: number }> = [
    { styleName: 'mark_pen', defaultDisplayText: 'Highlighter', order: 0 },
    { styleName: 'wavy_line', defaultDisplayText: 'Wavy', order: 1 },
    { styleName: 'underline_straight', defaultDisplayText: 'Underline', order: 2 },
  ]
  return items.map((item) => ({
    markType: 'drawline',
    styleName: item.styleName,
    classValue: '',
    displayColor: DEFAULT_HTML_MARK_COLORS[item.styleName],
    defaultColor: DEFAULT_HTML_MARK_COLORS[item.styleName],
    displayTextKey: `mark_style_${item.styleName}`,
    defaultDisplayText: item.defaultDisplayText,
    order: item.order,
  }))
}
