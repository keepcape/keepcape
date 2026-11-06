import { describe, expect, it } from 'vitest'
import {
  resolveIsCompactChrome,
  resolveIsTouchChrome,
  resolveLayoutSize,
  resolvePointerClass,
} from '@/composables/adaptiveChrome'

describe('adaptiveChrome', () => {
  it('maps width to compact, medium and expanded', () => {
    expect(resolveLayoutSize(375)).toBe('compact')
    expect(resolveLayoutSize(767)).toBe('compact')
    expect(resolveLayoutSize(768)).toBe('medium')
    expect(resolveLayoutSize(1023)).toBe('medium')
    expect(resolveLayoutSize(1024)).toBe('expanded')
  })

  it('uses compact chrome for coarse or hybrid pointers below the expanded layout', () => {
    expect(resolveIsCompactChrome(375, 'coarse')).toBe(true)
    expect(resolveIsCompactChrome(375, 'hybrid')).toBe(true)
    expect(resolveIsCompactChrome(800, 'coarse')).toBe(true)
    expect(resolveIsCompactChrome(1023, 'coarse')).toBe(true)
    expect(resolveIsCompactChrome(375, 'fine')).toBe(false)
    expect(resolveIsCompactChrome(1024, 'coarse')).toBe(false)
  })

  it('keeps touch chrome across the workspace sidebar width with hysteresis', () => {
    expect(resolveIsTouchChrome(1023, 'coarse', false)).toBe(true)
    expect(resolveIsTouchChrome(1024, 'coarse', false)).toBe(false)
    expect(resolveIsTouchChrome(1050, 'coarse', true)).toBe(true)
    expect(resolveIsTouchChrome(1080, 'coarse', true)).toBe(false)
    expect(resolveIsTouchChrome(800, 'fine', true)).toBe(false)
  })

  it('treats an unknown pointer as fine when media queries do not match', () => {
    expect(resolvePointerClass()).toBe('fine')
  })
})
