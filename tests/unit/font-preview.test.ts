import { describe, expect, it } from 'vitest'
import {
  FONT_PREVIEW_DEFAULT,
  FONT_PREVIEW_MAX_LENGTH,
  clampFontPreviewText,
  fontPreviewDirectory,
  fontPreviewFileKey,
  fontPreviewTextKey,
  normalizeFontPreviewText,
  previewTextDirection,
  rewritePreviewFontFamily,
} from '@/services/font/fontPreview'

describe('font preview text', () => {
  it('keeps the preview within the code point limit', () => {
    const overflow = 'a'.repeat(FONT_PREVIEW_MAX_LENGTH + 10)
    const emoji = '😀'.repeat(FONT_PREVIEW_MAX_LENGTH + 10)
    expect(clampFontPreviewText(overflow)).toHaveLength(FONT_PREVIEW_MAX_LENGTH)
    expect(Array.from(clampFontPreviewText(emoji))).toHaveLength(FONT_PREVIEW_MAX_LENGTH)
  })

  it('uses the default sentence when the text is blank', () => {
    expect(normalizeFontPreviewText('   ')).toBe(FONT_PREVIEW_DEFAULT)
    expect(normalizeFontPreviewText('  Hi  ')).toBe('Hi')
  })

  it('hashes text and font names into path-safe keys', () => {
    const textKey = fontPreviewTextKey('你好/世界')
    const fontKey = fontPreviewFileKey({ source: 'imported', name: 'imported:fonts/imported/a.ttf' })
    expect(textKey).toMatch(/^[0-9a-f]+$/)
    expect(fontKey).toMatch(/^[0-9a-f]+$/)
    expect(fontPreviewDirectory('你好/世界')).toBe(`fonts/preview/${textKey}`)
    expect(fontPreviewTextKey(FONT_PREVIEW_DEFAULT)).toBe(fontPreviewTextKey("  Make clear what you don't understand.  "))
  })

  it('rewrites a google font family without dropping its file url', () => {
    const css = "@font-face { font-family: 'Roboto'; src: url(https://example.com/a.woff2) format('woff2'); }"
    const rewritten = rewritePreviewFontFamily(css, 'preview-abc')
    expect(rewritten).toContain('font-family: "preview-abc";')
    expect(rewritten).toContain('url(https://example.com/a.woff2)')
  })

  it('follows the preview text direction', () => {
    expect(previewTextDirection('Hello')).toBe('ltr')
    expect(previewTextDirection('مرحبا')).toBe('rtl')
  })
})
