import { describe, expect, it } from 'vitest'
import { getViteAssetBaseUrl, resolveAssetUrl } from '@/config/assetBase'

describe('assetBase', () => {
  it('leaves relative paths unchanged when Vite base is not an absolute CDN URL', () => {
    expect(getViteAssetBaseUrl()).toBe('')
    expect(resolveAssetUrl('locales/zh-cn.json')).toBe('locales/zh-cn.json')
  })

  it('joins locale paths onto an absolute CDN base', () => {
    expect(resolveAssetUrl('locales/zh-cn.json', 'https://cdn.tiefeiying.com/keepcape/reader/')).toBe(
      'https://cdn.tiefeiying.com/keepcape/reader/locales/zh-cn.json',
    )
  })
})
