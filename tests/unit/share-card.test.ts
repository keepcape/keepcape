import { describe, expect, it } from 'vitest'
import { canShareImageFile } from '@/services/share/card/exportShareCard'
import { rememberShareFont } from '@/services/share/card/shareCardPrefs'
import { buildShareQrUrl } from '@/services/share/card/shareQrUrl'
import type { ShareFontChoice } from '@/services/share/card/types'

const font = (name: string): ShareFontChoice => ({
  name,
  title: name,
  family: name,
})

describe('buildShareQrUrl', () => {
  it('uses the site root when there is no promotion code', () => {
    expect(buildShareQrUrl()).toBe('https://keepcape.com')
    expect(buildShareQrUrl('  ')).toBe('https://keepcape.com')
  })

  it('appends the promotion code', () => {
    expect(buildShareQrUrl('ab c')).toBe('https://keepcape.com/?msid=ab%20c')
  })
})

describe('rememberShareFont', () => {
  it('puts the latest font first and drops duplicates past the limit', () => {
    const recent = [font('a'), font('b'), font('c')]
    expect(rememberShareFont(recent, font('b'), 3).map((item) => item.name)).toEqual(['b', 'a', 'c'])
    expect(rememberShareFont(recent, font('d'), 3).map((item) => item.name)).toEqual(['d', 'a', 'b'])
  })
})

describe('canShareImageFile', () => {
  it('shares only when the platform accepts files', () => {
    const file = new File(['x'], 'keepcape.png', { type: 'image/png' })
    expect(canShareImageFile({}, file)).toBe(false)
    expect(canShareImageFile({ share: async () => {}, canShare: () => false }, file)).toBe(false)
    expect(canShareImageFile({ share: async () => {}, canShare: () => true }, file)).toBe(true)
  })
})
