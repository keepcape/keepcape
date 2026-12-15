import { describe, expect, it } from "vitest"
import {
    canDownscaleImageMime,
    planDisplayDecode,
    shouldReloadDisplayBitmap,
    sniffImageMime,
} from "@/mediaTypes/html/image/imageLoader/displayDecodeSize"

const box = {
    columnWidth: 800,
    columnHeight: 1000,
    maxImageWidthRatio: 0.7,
    maxImageHeightRatio: 0.7,
    devicePixelRatio: 2,
    inline: false,
    fontSizePx: 16,
}

describe("planDisplayDecode", () => {
    it("sizes a wide photo to the column box times the device pixel ratio", () => {
        const plan = planDisplayDecode({
            ...box,
            intrinsicWidth: 4000,
            intrinsicHeight: 3000,
        })
        expect(plan).toEqual({
            width: 1120,
            height: 840,
            longEdge: 1120,
            downscale: true,
        })
    })

    it("caps the long edge at 2048", () => {
        const plan = planDisplayDecode({
            ...box,
            columnWidth: 4000,
            columnHeight: 4000,
            maxImageWidthRatio: 1,
            maxImageHeightRatio: 1,
            devicePixelRatio: 3,
            intrinsicWidth: 10000,
            intrinsicHeight: 5000,
        })
        expect(plan).toEqual({
            width: 2048,
            height: 1024,
            longEdge: 2048,
            downscale: true,
        })
    })

    it("does not shrink a portrait by the height ratio", () => {
        const plan = planDisplayDecode({
            ...box,
            columnWidth: 709,
            columnHeight: 849,
            devicePixelRatio: 1,
            intrinsicWidth: 1748,
            intrinsicHeight: 2376,
        })
        expect(plan).toEqual({
            width: 496,
            height: 675,
            longEdge: 675,
            downscale: true,
        })
    })

    it("does not enlarge an image that already fits the display box", () => {
        const plan = planDisplayDecode({
            ...box,
            intrinsicWidth: 100,
            intrinsicHeight: 80,
        })
        expect(plan?.downscale).toBe(false)
        expect(plan?.longEdge).toBe(200)
    })

    it("sizes inline images from the font size instead of the column", () => {
        const plan = planDisplayDecode({
            ...box,
            columnWidth: 5000,
            columnHeight: 5000,
            inline: true,
            fontSizePx: 20,
            intrinsicWidth: 800,
            intrinsicHeight: 400,
        })
        expect(plan).toEqual({
            width: 80,
            height: 40,
            longEdge: 80,
            downscale: true,
        })
    })
})

describe("raster mime", () => {
    it("downscales jpeg, png, and webp only", () => {
        expect(canDownscaleImageMime("image/jpeg")).toBe(true)
        expect(canDownscaleImageMime("image/png")).toBe(true)
        expect(canDownscaleImageMime("image/webp")).toBe(true)
        expect(canDownscaleImageMime("image/gif")).toBe(false)
        expect(canDownscaleImageMime("image/svg+xml")).toBe(false)
    })

    it("sniffs gif and svg bytes as types that stay original", () => {
        const gif = sniffImageMime(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))
        const svg = sniffImageMime(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'></svg>"))
        expect(gif).toBe("image/gif")
        expect(svg).toBe("image/svg+xml")
        expect(canDownscaleImageMime(gif)).toBe(false)
        expect(canDownscaleImageMime(svg)).toBe(false)
    })
})

describe("shouldReloadDisplayBitmap", () => {
    it("reloads when the target long edge moves by more than 128px", () => {
        expect(shouldReloadDisplayBitmap(1000, 1129, true, true)).toBe(true)
        expect(shouldReloadDisplayBitmap(1000, 1128, true, true)).toBe(false)
    })

    it("reloads when a previously full image now needs a display bitmap", () => {
        expect(shouldReloadDisplayBitmap(1100, 1000, false, true)).toBe(true)
    })

    it("leaves an image that already needed a display bitmap and stayed original", () => {
        expect(shouldReloadDisplayBitmap(1000, 1000, false, true, true)).toBe(false)
    })
})
