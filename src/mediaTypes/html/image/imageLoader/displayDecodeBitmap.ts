import { canDownscaleImageMime, canonicalImageMime } from "./displayDecodeSize"

const JPEG_QUALITY = 0.95
const WEBP_QUALITY = 0.95

let webpExportSupported: boolean | null = null

const canExportWebp = () => {
    if (webpExportSupported != null) {
        return webpExportSupported
    }
    try {
        const canvas = document.createElement("canvas")
        canvas.width = 1
        canvas.height = 1
        webpExportSupported = canvas.toDataURL("image/webp").startsWith("data:image/webp")
    } catch {
        webpExportSupported = false
    }
    return webpExportSupported
}

const chooseOutputMime = (sourceMime: string) => {
    if (canonicalImageMime(sourceMime) === "image/jpeg") {
        return "image/jpeg"
    }
    if (canExportWebp()) {
        return "image/webp"
    }
    return "image/png"
}

const canvasToBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) => new Promise<Blob | null>((resolve) => {
    canvas.toBlob((blob) => resolve(blob), type, quality)
})

/**
 * Decode a raster blob at the display pixel size.
 * Falls back to a full decode plus a canvas scale when resize options are unavailable.
 */
export const createDownscaledImageBlob = async (
    blob: Blob,
    size: { width: number; height: number },
    mime: string,
    resizeQuality: ImageBitmapOptions["resizeQuality"] = "high",
): Promise<Blob | null> => {
    if (!canDownscaleImageMime(mime) || size.width <= 0 || size.height <= 0) {
        return null
    }
    if (typeof createImageBitmap !== "function" || typeof document === "undefined") {
        return null
    }

    let bitmap: ImageBitmap | null = null
    try {
        const resizeOptions: ImageBitmapOptions = {
            resizeWidth: size.width,
            resizeHeight: size.height,
            resizeQuality,
        }
        try {
            bitmap = await createImageBitmap(blob, resizeOptions)
        } catch {
            bitmap = await createImageBitmap(blob)
        }
        const canvas = document.createElement("canvas")
        canvas.width = size.width
        canvas.height = size.height
        const context = canvas.getContext("2d")
        if (!context) {
            return null
        }
        context.drawImage(bitmap, 0, 0, size.width, size.height)
        const outputMime = chooseOutputMime(mime)
        const quality = outputMime === "image/png" ? undefined : outputMime === "image/jpeg" ? JPEG_QUALITY : WEBP_QUALITY
        return await canvasToBlob(canvas, outputMime, quality)
    } catch {
        return null
    } finally {
        bitmap?.close()
    }
}
