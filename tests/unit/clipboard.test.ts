import { describe, expect, it, vi } from 'vitest'
import { WebClipboard } from '@/fileVisitor/WebClipboard'

describe('WebClipboard', () => {
  it('writes text through the clipboard API', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await new WebClipboard().writeText('hello')
    expect(writeText).toHaveBeenCalledWith('hello')
    vi.unstubAllGlobals()
  })

  it('treats PNG as the only clipboard image type when supports() is missing', () => {
    vi.stubGlobal('ClipboardItem', function ClipboardItem() {})
    const clipboard = new WebClipboard()
    expect(clipboard.supportsImageType('image/png')).toBe(true)
    expect(clipboard.supportsImageType('image/jpeg')).toBe(false)
    vi.unstubAllGlobals()
  })

  it('uses ClipboardItem.supports when the browser provides it', () => {
    vi.stubGlobal('ClipboardItem', { supports: (type: string) => type === 'image/jpeg' })
    const clipboard = new WebClipboard()
    expect(clipboard.supportsImageType('image/jpeg')).toBe(true)
    expect(clipboard.supportsImageType('image/webp')).toBe(false)
    vi.unstubAllGlobals()
  })
})
