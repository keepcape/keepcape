export const DISPLAY_BITMAP_EDGE_CAP = 2048
export const DISPLAY_BITMAP_EDGE_RELOAD_PX = 128
export const DISPLAY_BITMAP_ATTR = "data-display-bitmap"
export const DISPLAY_EDGE_ATTR = "data-display-edge"
export const DISPLAY_NEEDED_ATTR = "data-display-needed"
export const DISPLAY_GENERATION_ATTR = "data-display-generation"

const MIN_DEVICE_PIXEL_RATIO = 1
const MAX_DEVICE_PIXEL_RATIO = 3

export type DisplayDecodeInput = {
    intrinsicWidth: number
    intrinsicHeight: number
    columnWidth: number
    columnHeight: number
    maxImageWidthRatio: number
    maxImageHeightRatio: number
    devicePixelRatio: number
    inline: boolean
    fontSizePx: number
}

export type DisplayDecodePlan = {
    width: number
    height: number
    longEdge: number
    downscale: boolean
}

const finite = (value: number) => Number.isFinite(value) ? value : 0

export const clampDevicePixelRatio = (value: number) => {
    const ratio = finite(value)
    if (ratio <= 0) {
        return MIN_DEVICE_PIXEL_RATIO
    }
    return Math.min(MAX_DEVICE_PIXEL_RATIO, Math.max(MIN_DEVICE_PIXEL_RATIO, ratio))
}

/**
 * CSS size from `getImageFitStyles`.
 * Width uses the column box times the width ratio. Height follows the intrinsic
 * aspect ratio, then yields to the column box. The height ratio is not applied
 * here: that override only exists on the single-image height rule.
 */
const fitReadingImage = (
    intrinsicWidth: number,
    intrinsicHeight: number,
    columnWidth: number,
    columnHeight: number,
    widthRatio: number,
) => {
    if (intrinsicWidth <= 0 || intrinsicHeight <= 0 || columnWidth <= 0 || widthRatio <= 0) {
        return null
    }
    const maxWidth = columnWidth * widthRatio
    const heightAtMaxWidth = maxWidth * intrinsicHeight / intrinsicWidth
    const heightLimits = [
        intrinsicHeight,
        columnWidth * intrinsicHeight / intrinsicWidth,
    ]
    if (columnHeight > 0) {
        heightLimits.push(columnHeight)
    }
    const maxHeight = Math.min(...heightLimits)
    if (heightAtMaxWidth <= maxHeight) {
        return { width: maxWidth, height: heightAtMaxWidth }
    }
    return {
        width: maxHeight * intrinsicWidth / intrinsicHeight,
        height: maxHeight,
    }
}

const capLongEdge = (width: number, height: number) => {
    const longEdge = Math.max(width, height)
    if (longEdge <= DISPLAY_BITMAP_EDGE_CAP) {
        return { width, height }
    }
    const scale = DISPLAY_BITMAP_EDGE_CAP / longEdge
    return {
        width: width * scale,
        height: height * scale,
    }
}

/**
 * Pixel size of the bitmap used in the reading flow.
 * `downscale` is false when the original is already smaller than the target.
 */
export const planDisplayDecode = (input: DisplayDecodeInput): DisplayDecodePlan | null => {
    const intrinsicWidth = finite(input.intrinsicWidth)
    const intrinsicHeight = finite(input.intrinsicHeight)
    if (intrinsicWidth <= 0 || intrinsicHeight <= 0) {
        return null
    }

    const devicePixelRatio = clampDevicePixelRatio(input.devicePixelRatio)
    let fitted: { width: number; height: number } | null
    if (input.inline) {
        const fontSize = finite(input.fontSizePx) > 0 ? finite(input.fontSizePx) : 16
        fitted = {
            width: fontSize * (intrinsicWidth / intrinsicHeight),
            height: fontSize,
        }
    } else {
        fitted = fitReadingImage(
            intrinsicWidth,
            intrinsicHeight,
            finite(input.columnWidth),
            finite(input.columnHeight),
            finite(input.maxImageWidthRatio),
        )
    }
    if (!fitted) {
        return null
    }

    const capped = capLongEdge(fitted.width * devicePixelRatio, fitted.height * devicePixelRatio)
    const width = Math.max(1, Math.round(capped.width))
    const height = Math.max(1, Math.round(capped.height))
    const longEdge = Math.max(width, height)
    const intrinsicLongEdge = Math.max(intrinsicWidth, intrinsicHeight)
    return {
        width,
        height,
        longEdge,
        downscale: longEdge < intrinsicLongEdge,
    }
}

export const shouldReloadDisplayBitmap = (
    recordedEdge: number,
    nextEdge: number,
    wasDownscaled: boolean,
    needsDownscale: boolean,
    recordedNeed = false,
) => {
    if (!wasDownscaled && needsDownscale && !recordedNeed) {
        return true
    }
    if (!Number.isFinite(recordedEdge) || !Number.isFinite(nextEdge)) {
        return false
    }
    return Math.abs(nextEdge - recordedEdge) > DISPLAY_BITMAP_EDGE_RELOAD_PX
}

export const canonicalImageMime = (mime: string) => {
    const type = mime.toLowerCase().split(";")[0]?.trim() ?? ""
    if (type === "image/jpg" || type === "image/pjpeg") {
        return "image/jpeg"
    }
    if (type === "image/x-png") {
        return "image/png"
    }
    return type
}

export const canDownscaleImageMime = (mime: string) => {
    const type = canonicalImageMime(mime)
    return type === "image/jpeg" || type === "image/png" || type === "image/webp"
}

export const sniffImageMime = (bytes: Uint8Array) => {
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
        return "image/jpeg"
    }
    if (bytes.length >= 8
        && bytes[0] === 0x89
        && bytes[1] === 0x50
        && bytes[2] === 0x4e
        && bytes[3] === 0x47) {
        return "image/png"
    }
    if (bytes.length >= 6
        && bytes[0] === 0x47
        && bytes[1] === 0x49
        && bytes[2] === 0x46
        && bytes[3] === 0x38) {
        return "image/gif"
    }
    if (bytes.length >= 12
        && bytes[0] === 0x52
        && bytes[1] === 0x49
        && bytes[2] === 0x46
        && bytes[3] === 0x46
        && bytes[8] === 0x57
        && bytes[9] === 0x45
        && bytes[10] === 0x42
        && bytes[11] === 0x50) {
        return "image/webp"
    }
    const head = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.length, 64))).trim().toLowerCase()
    if (head.startsWith("<svg") || (head.startsWith("<?xml") && head.includes("<svg"))) {
        return "image/svg+xml"
    }
    return ""
}
