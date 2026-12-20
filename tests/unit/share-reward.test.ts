import { describe, expect, it } from 'vitest'
import { ensureBrandName, presetShareText, stripShareUrls } from '@/services/share/reward/shareDraft'
import { canOfferShareReward, isAlreadyShared } from '@/services/share/reward/shareTopup'

describe('share reward', () => {
  it('hides the share button until the user is logged in, out of quota, and still eligible', () => {
    expect(canOfferShareReward(false, true, true)).toBe(false)
    expect(canOfferShareReward(true, false, true)).toBe(false)
    expect(canOfferShareReward(true, true, false)).toBe(false)
    expect(canOfferShareReward(true, true, true)).toBe(true)
  })

  it('treats an already-shared response as claimed', () => {
    expect(isAlreadyShared({ success: false, description: 'Already shared.' })).toBe(true)
    expect(isAlreadyShared({ success: false, description: 'Please try again.' })).toBe(false)
    expect(isAlreadyShared({ success: true })).toBe(false)
  })

  it('removes urls and keeps the brand name', () => {
    expect(stripShareUrls('我在读这一页 https://keepcape.com 接着往下。')).toBe('我在读这一页 接着往下。')
    expect(stripShareUrls('Ask this page. https://example.com/book')).toBe('Ask this page.')
    expect(ensureBrandName('读到难句时，我选中就能接着往下。', 'zh-cn')).toBe(
      '读到难句时，我选中就能接着往下。Keepcape。',
    )
    expect(ensureBrandName('"When a sentence stops me, I keep going"', 'en-us')).toBe(
      'When a sentence stops me, I keep going. Keepcape.',
    )
    expect(ensureBrandName('竖排时我还是用 Keepcape 读古籍。', 'zh-cn')).toBe(
      '竖排时我还是用 Keepcape 读古籍。',
    )
  })

  it('falls back to a preset sentence that already names Keepcape', () => {
    expect(presetShareText('zh-cn')).toContain('Keepcape')
    expect(presetShareText('zh-TW')).toContain('選中這一段')
    expect(presetShareText('en-US')).toContain('Keepcape')
  })
})
