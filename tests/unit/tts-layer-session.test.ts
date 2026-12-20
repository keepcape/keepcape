import { describe, expect, it } from 'vitest'
import { mapTtsOffsetAcrossLayers, ttsScopeForLayer } from '@/mediaTypes/html/fulltext/mapTtsLayerOffset'
import { resolveTtsPlaybackState } from '@/services/tts/mediaSession'

describe('mapTtsOffsetAcrossLayers', () => {
  it('maps a translation offset back onto the source paragraph', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p><st>Hello world</st><mt>你好世界</mt></p>'
    const mapped = mapTtsOffsetAcrossLayers(
      root,
      1,
      ttsScopeForLayer('translation'),
      ttsScopeForLayer('original'),
    )
    expect(mapped).toBeGreaterThanOrEqual(0)
    expect(mapped).toBeLessThanOrEqual('Hello world'.length)
  })

  it('maps a source offset onto the translation layer', () => {
    const root = document.createElement('div')
    root.innerHTML = '<p><st>Hello world</st><mt>你好世界</mt></p>'
    const mapped = mapTtsOffsetAcrossLayers(
      root,
      0,
      ttsScopeForLayer('original'),
      ttsScopeForLayer('translation'),
    )
    expect(mapped).toBe(0)
  })
})

describe('resolveTtsPlaybackState', () => {
  it('reports playing, paused, or none', () => {
    expect(resolveTtsPlaybackState(true, false)).toBe('playing')
    expect(resolveTtsPlaybackState(true, true)).toBe('paused')
    expect(resolveTtsPlaybackState(false, false)).toBe('none')
  })
})
