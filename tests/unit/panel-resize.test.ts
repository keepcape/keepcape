import { describe, expect, it } from 'vitest'
import { nextPanelWidth } from '@/components/reader-chrome/composables/usePanelResize'

describe('nextPanelWidth', () => {
  it('grows the start panel when the handle moves toward inline-end', () => {
    expect(nextPanelWidth('start', 280, 100, 140, false)).toBe(320)
    expect(nextPanelWidth('start', 280, 100, 60, true)).toBe(320)
  })

  it('grows the end panel when the handle moves toward inline-start', () => {
    expect(nextPanelWidth('end', 280, 100, 60, false)).toBe(320)
    expect(nextPanelWidth('end', 280, 100, 140, true)).toBe(320)
  })
})
