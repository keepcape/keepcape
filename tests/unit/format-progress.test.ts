import { describe, expect, it } from 'vitest'
import { formatProgress } from '@/bookshelf/formatProgress'

describe('formatProgress', () => {
  it('shows 0% for missing or zero progress', () => {
    expect(formatProgress()).toBe('0%')
    expect(formatProgress(0)).toBe('0%')
    expect(formatProgress(Number.NaN)).toBe('0%')
  })

  it('shows 100% when complete', () => {
    expect(formatProgress(1)).toBe('100%')
    expect(formatProgress(1.2)).toBe('100%')
  })

  it('formats partial progress with two decimals', () => {
    expect(formatProgress(0.5)).toBe('50.00%')
    expect(formatProgress(0.1234)).toBe('12.34%')
  })
})
