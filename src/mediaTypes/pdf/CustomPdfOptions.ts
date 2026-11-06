import { PdfOptions } from '@foxycape/core/mediaTypes/pdf/PdfOptions'
import type { PdfScrollMode, PdfSpreadMode } from '@foxycape/core/mediaTypes/pdf/renderer/layout/IPdfRendererLayout'

/** When theme color remap is enabled, which color modes it applies to. */
export type PdfThemeColorRemapMode = 'dark' | 'light' | 'both'

/** Fields that the view settings panel can change at runtime. */
export type PdfViewPreferenceKey =
  | 'enableViewPdfImages'
  | 'enableViewWholePagePdfImages'
  | 'enablePdfThemeColorRemap'
  | 'pdfThemeColorRemapMode'

export type PdfViewPreferences = Pick<CustomPdfOptions, PdfViewPreferenceKey>
export type PdfViewPreferencePatch = Partial<PdfViewPreferences>

/** pdf.js span text layer. Matches core PdfOptions default. */
const SPAN_TEXT_LAYER_MODE = 1
/** Custom SVG text layer (PdfSvgBuilder). Desktop hosts opt in. */
const SVG_TEXT_LAYER_MODE = 2

let defaultTextLayerMode = SPAN_TEXT_LAYER_MODE
let defaultMaxCanvasPixels = 0
let handheldPdfLimits = false

/** pdf.js mobile canvas budget, about five million pixels. */
export const HANDHELD_MAX_CANVAS_PIXELS = 5_242_880
/** RGBA byte budget that makes the worker downscale an image before painting it. */
export const HANDHELD_CANVAS_MAX_AREA_BYTES = 16 * 1024 * 1024

export const isHandheldPdfDevice = () => handheldPdfLimits

export const initializeCustomPdfOptionDefaults = (deviceType: string) => {
  const handheld = deviceType !== 'desktop'
  defaultTextLayerMode = handheld ? SPAN_TEXT_LAYER_MODE : SVG_TEXT_LAYER_MODE
  defaultMaxCanvasPixels = handheld ? HANDHELD_MAX_CANVAS_PIXELS : 0
  handheldPdfLimits = handheld
}

export const applyHandheldPdfDecodeLimits = (params: Record<string, unknown>) => {
  if (!handheldPdfLimits) {
    return
  }
  params.canvasMaxAreaInBytes = HANDHELD_CANVAS_MAX_AREA_BYTES
  params.isImageDecoderSupported = false
}

/**
 * Host PDF options — extends core PdfOptions without modifying it.
 */
export class CustomPdfOptions extends PdfOptions {
  textLayerMode = defaultTextLayerMode
  maxCanvasPixels = defaultMaxCanvasPixels

  /** Enable hover/tap preview for embedded (non-full-page) PDF images. */
  enableViewPdfImages = true

  /** Enable hover/tap preview when an embedded image matches the page size. */
  enableViewWholePagePdfImages = false

  /**
   * Remap PDF page canvas colors to the reader theme (CIELAB greyscale mapping).
   * Color images stay original; grayscale images invert in dark theme.
   */
  enablePdfThemeColorRemap = true

  /**
   * When to apply theme color remap.
   * - `dark`: only when reader theme is dark
   * - `light`: only when reader theme is light
   * - `both`: always
   */
  pdfThemeColorRemapMode: PdfThemeColorRemapMode = 'both'

  /** Minimum original image width (px) to treat as previewable. */
  imageMinWidth = 100

  /** Minimum original image height (px) to treat as previewable. */
  imageMinHeight = 100
  contentWrapperBorderRadius: number = 3
  enableContentWrapperBorderRadius: boolean

  /**
   * Runtime-only: install disk-backed CMap / standard-font factories on getDocument.
   * Not persisted in settings.
   */
  documentInitParametersCallback?: (documentInitParameters: Record<string, unknown>) => void

  /** Persisted PDF viewer scroll direction. Applied after the viewer is ready. */
  scrollMode?: PdfScrollMode

  /** Persisted PDF page spread. Applied after the viewer is ready. */
  spreadMode?: PdfSpreadMode

  /** Dark theme text brightness overlay (0.3–1). Omitted when catalog default. */
  contentTextColorAlpha?: number
}

/** Shared defaults for host persistence and reader construction. */
export const DEFAULT_PDF_VIEW_PREFERENCES: PdfViewPreferences = (() => {
  const defaults = new CustomPdfOptions()
  return {
    enableViewPdfImages: defaults.enableViewPdfImages,
    enableViewWholePagePdfImages: defaults.enableViewWholePagePdfImages,
    enablePdfThemeColorRemap: defaults.enablePdfThemeColorRemap,
    pdfThemeColorRemapMode: defaults.pdfThemeColorRemapMode,
  }
})()

export const isPdfImagePreviewEnabled = (options: {
  enableViewPdfImages: boolean
  enableViewWholePagePdfImages: boolean
}) => options.enableViewPdfImages || options.enableViewWholePagePdfImages
