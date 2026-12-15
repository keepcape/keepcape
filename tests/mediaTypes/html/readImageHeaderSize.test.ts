import { describe, expect, it } from "vitest"
import { readBlobImageHeaderSize, readImageHeaderSize } from "@/mediaTypes/html/image/imageLoader/readImageHeaderSize"

const concat = (...parts: Uint8Array[]) => {
    const length = parts.reduce((sum, part) => sum + part.length, 0)
    const bytes = new Uint8Array(length)
    let offset = 0
    for (const part of parts) {
        bytes.set(part, offset)
        offset += part.length
    }
    return bytes
}

const jpegSof = (width: number, height: number) => new Uint8Array([
    0xff, 0xc0, 0x00, 0x11, 0x08,
    (height >> 8) & 0xff, height & 0xff,
    (width >> 8) & 0xff, width & 0xff,
    0x03, 0x01, 0x11, 0x00, 0x02, 0x11, 0x00, 0x03, 0x11, 0x00,
])

const jpeg = (width: number, height: number, beforeSof = new Uint8Array()) =>
    concat(new Uint8Array([0xff, 0xd8]), beforeSof, jpegSof(width, height))

const exifOrientation = (orientation: number) => {
    const segment = new Uint8Array(32)
    segment.set([
        0xff, 0xe1, 0x00, 0x1e,
        0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
        0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
        0x00, 0x01,
        0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, (orientation >> 8) & 0xff, orientation & 0xff, 0x00, 0x00,
    ])
    return segment
}

describe("readImageHeaderSize", () => {
    it("reads a JPEG SOF that follows another segment", () => {
        const app = new Uint8Array([0xff, 0xe0, 0x00, 0x04, 0x00, 0x00])
        expect(readImageHeaderSize(jpeg(400, 300, app))).toEqual({ width: 400, height: 300 })
    })

    it("swaps JPEG axes for EXIF orientations that rotate 90 degrees", () => {
        expect(readImageHeaderSize(jpeg(400, 300, exifOrientation(6)))).toEqual({ width: 300, height: 400 })
        expect(readImageHeaderSize(jpeg(400, 300, exifOrientation(1)))).toEqual({ width: 400, height: 300 })
    })

    it("reads a PNG IHDR", () => {
        const png = new Uint8Array(24)
        png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52])
        png[16] = 0x00
        png[17] = 0x00
        png[18] = 0x01
        png[19] = 0x40
        png[20] = 0x00
        png[21] = 0x00
        png[22] = 0x00
        png[23] = 0xf0
        expect(readImageHeaderSize(png)).toEqual({ width: 320, height: 240 })
    })

    it("reads a GIF logical screen", () => {
        const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x40, 0x01, 0xf0, 0x00])
        expect(readImageHeaderSize(gif)).toEqual({ width: 320, height: 240 })
    })

    it("reads a WebP extended canvas", () => {
        const webp = new Uint8Array(30)
        webp.set([
            0x52, 0x49, 0x46, 0x46, 0x16, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
            0x56, 0x50, 0x38, 0x58, 0x0a, 0x00, 0x00, 0x00,
        ])
        webp[24] = 0x3f
        webp[25] = 0x01
        webp[27] = 0xef
        expect(readImageHeaderSize(webp)).toEqual({ width: 320, height: 240 })
    })

    it("reads a lossy WebP keyframe", () => {
        const webp = new Uint8Array(30)
        webp.set([
            0x52, 0x49, 0x46, 0x46, 0x16, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
            0x56, 0x50, 0x38, 0x20, 0x0a, 0x00, 0x00, 0x00,
            0x00, 0x00, 0x00, 0x9d, 0x01, 0x2a, 0x40, 0x01, 0xf0, 0x00,
        ])
        expect(readImageHeaderSize(webp)).toEqual({ width: 320, height: 240 })
    })

    it("reads a lossless WebP", () => {
        const widthMinusOne = 319
        const heightMinusOne = 239
        const bits = widthMinusOne | (heightMinusOne << 14)
        const webp = new Uint8Array(25)
        webp.set([
            0x52, 0x49, 0x46, 0x46, 0x11, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
            0x56, 0x50, 0x38, 0x4c, 0x05, 0x00, 0x00, 0x00, 0x2f,
        ])
        webp[21] = bits & 0xff
        webp[22] = (bits >> 8) & 0xff
        webp[23] = (bits >> 16) & 0xff
        webp[24] = (bits >> 24) & 0xff
        expect(readImageHeaderSize(webp)).toEqual({ width: 320, height: 240 })
    })

    it("returns null for a truncated JPEG and for SVG", () => {
        expect(readImageHeaderSize(new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x04]))).toBeNull()
        expect(readImageHeaderSize(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))).toBeNull()
    })
})

describe("readBlobImageHeaderSize", () => {
    it("reads a JPEG whose SOF sits past the first probe window", async () => {
        const appLength = 0xffff
        const app = new Uint8Array(2 + appLength)
        app[0] = 0xff
        app[1] = 0xe0
        app[2] = 0xff
        app[3] = 0xff
        const bytes = jpeg(640, 480, app)
        expect(bytes.length).toBeGreaterThan(64 * 1024)
        const size = await readBlobImageHeaderSize(new Blob([bytes], { type: "image/jpeg" }))
        expect(size).toEqual({ width: 640, height: 480 })
    })
})
