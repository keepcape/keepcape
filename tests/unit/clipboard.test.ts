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
})
