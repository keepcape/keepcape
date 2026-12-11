import { describe, expect, it, vi } from 'vitest'
import { copyToClipboard } from '@/lib/clipboard'

describe('copyToClipboard', () => {
  it('writes text through the clipboard API', async () => {
    const writeText = vi.fn(async () => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    await expect(copyToClipboard('hello')).resolves.toBe(true)
    expect(writeText).toHaveBeenCalledWith('hello')
    vi.unstubAllGlobals()
  })
})
