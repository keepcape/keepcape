import { describe, expect, it } from 'vitest'
import { Progress } from '@foxycape/core/kernal'
import {
  resolveDisplayProgress,
  resolveDisplayProgressRatio,
} from '@/reader-api/resolveDisplayProgress'
import { applyStoredReadingProgress } from '@/storage/applyStoredReadingProgress'

const progress = (current: number, total = 1) => new Progress(total, current)

describe('resolveDisplayProgress', () => {
  it('keeps a saved ratio when precise progress is still 0 after restore', () => {
    const cached = progress(0.42)
    expect(resolveDisplayProgressRatio(progress(0), cached)).toBeCloseTo(0.42)
    expect(resolveDisplayProgress(null, cached)).toBe(cached)
  })

  it('uses the computed progress once the renderer has a real position', () => {
    const precise = progress(0.57)
    expect(resolveDisplayProgressRatio(precise, progress(0.42))).toBeCloseTo(0.57)
  })

  it('stays at 0 when the book really starts at the beginning', () => {
    expect(resolveDisplayProgressRatio(progress(0), progress(0))).toBe(0)
    expect(resolveDisplayProgressRatio(undefined, undefined)).toBe(0)
  })
})

describe('applyStoredReadingProgress', () => {
  it('writes the stored progress onto the reader context', () => {
    const stored = progress(0.3)
    const reader = { context: { progress: progress(0) } }
    applyStoredReadingProgress(reader as never, stored)
    expect(reader.context.progress).toBe(stored)
  })
})
