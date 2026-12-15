import { sniffImageMime } from "./displayDecodeSize"

export type ImageHeaderSize = {
    width: number
    height: number
}

export const IMAGE_HEADER_PROBE_BYTES = 64 * 1024

const positiveSize = (width: number, height: number): ImageHeaderSize | null => {
    if (width <= 0 || height <= 0) {
        return null
    }
    return { width, height }
}

const readUint16BE = (bytes: Uint8Array, offset: number) => (bytes[offset] << 8) | bytes[offset + 1]

const readUint16LE = (bytes: Uint8Array, offset: number) => bytes[offset] | (bytes[offset + 1] << 8)

const readUint24LE = (bytes: Uint8Array, offset: number) =>
    bytes[offset] | (bytes[offset + 1] << 8) | (bytes[offset + 2] << 16)

const readUint32BE = (bytes: Uint8Array, offset: number) =>
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset)

const readUint32LE = (bytes: Uint8Array, offset: number) =>
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(offset, true)

const latin = (bytes: Uint8Array, offset: number, length: number) => {
    let text = ""
    for (let i = 0; i < length; i++) {
        text += String.fromCharCode(bytes[offset + i])
    }
    return text
}

/**
 * EXIF orientations 5–8 rotate the stored samples by 90 degrees.
 * `createImageBitmap` applies that rotation, so the header size has to swap axes too.
 */
const swapForExifOrientation = (size: ImageHeaderSize, orientation: number): ImageHeaderSize => {
    if (orientation < 5 || orientation > 8) {
        return size
    }
    return { width: size.height, height: size.width }
}

const readExifOrientation = (segment: Uint8Array): number => {
    if (segment.length < 16) {
        return 1
    }
    if (latin(segment, 2, 6) !== "Exif\0\0") {
        return 1
    }
    const tiff = 8
    const little = segment[tiff] === 0x49 && segment[tiff + 1] === 0x49
    const big = segment[tiff] === 0x4d && segment[tiff + 1] === 0x4d
    if (!little && !big) {
        return 1
    }
    const view = new DataView(segment.buffer, segment.byteOffset, segment.byteLength)
    const read16 = (offset: number) => view.getUint16(offset, little)
    const read32 = (offset: number) => view.getUint32(offset, little)
    if (read16(tiff + 2) !== 0x002a) {
        return 1
    }
    const ifd = tiff + read32(tiff + 4)
    if (ifd + 2 > segment.length) {
        return 1
    }
    const count = read16(ifd)
    for (let i = 0; i < count; i++) {
        const entry = ifd + 2 + i * 12
        if (entry + 12 > segment.length) {
            return 1
        }
        if (read16(entry) !== 0x0112) {
            continue
        }
        const value = read16(entry + 8)
        return value >= 1 && value <= 8 ? value : 1
    }
    return 1
}

const readJpegSize = (bytes: Uint8Array): ImageHeaderSize | null => {
    if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
        return null
    }
    let offset = 2
    let orientation = 1
    while (offset + 1 < bytes.length) {
        if (bytes[offset] !== 0xff) {
            return null
        }
        while (bytes[offset] === 0xff) {
            offset += 1
            if (offset >= bytes.length) {
                return null
            }
        }
        const marker = bytes[offset]
        offset += 1
        if (marker === 0xd9 || marker === 0xda) {
            return null
        }
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            continue
        }
        if (offset + 1 >= bytes.length) {
            return null
        }
        const segmentLength = readUint16BE(bytes, offset)
        if (segmentLength < 2 || offset + segmentLength > bytes.length) {
            return null
        }
        const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
        if (isSof) {
            if (segmentLength < 7) {
                return null
            }
            const height = readUint16BE(bytes, offset + 3)
            const width = readUint16BE(bytes, offset + 5)
            const size = positiveSize(width, height)
            return size ? swapForExifOrientation(size, orientation) : null
        }
        if (marker === 0xe1) {
            orientation = readExifOrientation(bytes.subarray(offset, offset + segmentLength))
        }
        offset += segmentLength
    }
    return null
}

const readPngSize = (bytes: Uint8Array): ImageHeaderSize | null => {
    if (bytes.length < 24 || sniffImageMime(bytes) !== "image/png") {
        return null
    }
    if (latin(bytes, 12, 4) !== "IHDR") {
        return null
    }
    return positiveSize(readUint32BE(bytes, 16), readUint32BE(bytes, 20))
}

const readGifSize = (bytes: Uint8Array): ImageHeaderSize | null => {
    if (bytes.length < 10) {
        return null
    }
    const header = latin(bytes, 0, 6)
    if (header !== "GIF87a" && header !== "GIF89a") {
        return null
    }
    return positiveSize(readUint16LE(bytes, 6), readUint16LE(bytes, 8))
}

const readWebpSize = (bytes: Uint8Array): ImageHeaderSize | null => {
    if (bytes.length < 25 || sniffImageMime(bytes) !== "image/webp") {
        return null
    }
    let offset = 12
    while (offset + 8 <= bytes.length) {
        const tag = latin(bytes, offset, 4)
        const size = readUint32LE(bytes, offset + 4)
        const data = offset + 8
        if (tag === "VP8X" && data + 10 <= bytes.length) {
            return positiveSize(1 + readUint24LE(bytes, data + 4), 1 + readUint24LE(bytes, data + 7))
        }
        if (tag === "VP8 " && data + 10 <= bytes.length) {
            if (bytes[data + 3] !== 0x9d || bytes[data + 4] !== 0x01 || bytes[data + 5] !== 0x2a) {
                return null
            }
            return positiveSize(readUint16LE(bytes, data + 6) & 0x3fff, readUint16LE(bytes, data + 8) & 0x3fff)
        }
        if (tag === "VP8L" && data + 5 <= bytes.length && bytes[data] === 0x2f) {
            const bits = readUint32LE(bytes, data + 1)
            return positiveSize((bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1)
        }
        if (data + size > bytes.length) {
            return null
        }
        const next = data + size + (size & 1)
        if (next <= offset) {
            return null
        }
        offset = next
    }
    return null
}

/**
 * Width and height from a JPEG, PNG, GIF, or WebP header.
 * Returns null when the bytes are truncated or not one of those formats.
 */
export const readImageHeaderSize = (bytes: Uint8Array): ImageHeaderSize | null => {
    if (bytes.length < 6) {
        return null
    }
    const mime = sniffImageMime(bytes)
    if (mime === "image/jpeg") {
        return readJpegSize(bytes)
    }
    if (mime === "image/png") {
        return readPngSize(bytes)
    }
    if (mime === "image/gif") {
        return readGifSize(bytes)
    }
    if (mime === "image/webp") {
        return readWebpSize(bytes)
    }
    return null
}

/**
 * Read only the header bytes of a blob. JPEG and WebP fall back to the whole
 * file when the size marker sits past the first probe window.
 */
export const readBlobImageHeaderSize = async (blob: Blob): Promise<ImageHeaderSize | null> => {
    if (blob.size <= 0) {
        return null
    }
    const headLength = Math.min(blob.size, IMAGE_HEADER_PROBE_BYTES)
    const head = new Uint8Array(await blob.slice(0, headLength).arrayBuffer())
    const parsed = readImageHeaderSize(head)
    if (parsed || headLength >= blob.size) {
        return parsed
    }
    const mime = sniffImageMime(head)
    if (mime !== "image/jpeg" && mime !== "image/webp") {
        return null
    }
    return readImageHeaderSize(new Uint8Array(await blob.arrayBuffer()))
}
