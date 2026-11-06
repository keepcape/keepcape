import type { FlipMode } from '@foxycape/core/kernal'
import { HtmlOptions } from '@foxycape/core/mediaTypes/html/HtmlOptions'
import { ContentCssVariables } from '@foxycape/core/mediaTypes/html/renderer/style/ContentCssVariables'

export const DEFAULT_CONTENTS_SHADOW_MARGIN = 20
export const DEFAULT_MOBILE_CONTENTS_SHADOW_MARGIN = 16
export const DEFAULT_FLIP_MODE: FlipMode = 'scroll'
export const DEFAULT_MOBILE_FLIP_MODE: FlipMode = 'page'

let defaultContentsShadowMargin = DEFAULT_CONTENTS_SHADOW_MARGIN
let defaultFlipMode: FlipMode = DEFAULT_FLIP_MODE

export const isMobileDeviceType = (deviceType: string) => deviceType.startsWith('mobile')

export const initializeCustomHtmlOptionDefaults = (deviceType: string) => {
  const isMobile = isMobileDeviceType(deviceType)
  defaultContentsShadowMargin = isMobile
    ? DEFAULT_MOBILE_CONTENTS_SHADOW_MARGIN
    : DEFAULT_CONTENTS_SHADOW_MARGIN
  defaultFlipMode = isMobile ? DEFAULT_MOBILE_FLIP_MODE : DEFAULT_FLIP_MODE
  ContentCssVariables.initializeDefaultVariables({
    [ContentCssVariables.FontSize]: deviceType === 'desktop' ? '20px' : '18px',
    [ContentCssVariables.TextLineHeight]: isMobile ? '1.8em' : '1.65em',
    [ContentCssVariables.ParagraphMarginTop]: isMobile ? '1em' : '0.5em',
    [ContentCssVariables.ParagraphMarginBottom]: isMobile ? '1em' : '0.5em',
  })
}

export const getDefaultContentsShadowMargin = () => defaultContentsShadowMargin

export const getDefaultFlipMode = () => defaultFlipMode

/**
 * Host HTML options — extends core HtmlOptions without modifying it.
 */
export class CustomHtmlOptions extends HtmlOptions {
  flipMode = defaultFlipMode
  contentsShadowMargin = defaultContentsShadowMargin

  /** Enable hover/tap preview for HTML / EPUB images. */
  enableViewHtmlImages = true

  /** Load system fonts via the Local Font Access API. */
  enableLocalFonts = false

  /** Dark theme: dim HTML images to follow text brightness. */
  enableImageBrightness = true

  /** Minimum original image width (px) to treat as previewable. */
  imageMinWidth = 100

  /** Minimum original image height (px) to treat as previewable. */
  imageMinHeight = 100
}

export const asCustomHtmlOptions = (options: HtmlOptions): CustomHtmlOptions =>
  options instanceof CustomHtmlOptions
    ? options
    : Object.assign(new CustomHtmlOptions(), options)
