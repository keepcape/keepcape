import { describe, expect, it } from 'vitest'
import { isWindowCaptionColumn, sidebarMeetsCaption } from '@/window/captionSide'

const columns = ['left-in-ltr', 'right-in-ltr']

describe('isWindowCaptionColumn', () => {
  it('reserves the visual left column when the system title bar is left to right', () => {
    expect(isWindowCaptionColumn('left-in-ltr', columns, 'left', 'ltr')).toBe(true)
    expect(isWindowCaptionColumn('right-in-ltr', columns, 'left', 'ltr')).toBe(false)
    expect(isWindowCaptionColumn('right-in-ltr', columns, 'left', 'rtl')).toBe(true)
    expect(isWindowCaptionColumn('left-in-ltr', columns, 'left', 'rtl')).toBe(false)
  })

  it('reserves the visual right column when the system title bar is right to left', () => {
    expect(isWindowCaptionColumn('right-in-ltr', columns, 'right', 'ltr')).toBe(true)
    expect(isWindowCaptionColumn('left-in-ltr', columns, 'right', 'ltr')).toBe(false)
    expect(isWindowCaptionColumn('left-in-ltr', columns, 'right', 'rtl')).toBe(true)
    expect(isWindowCaptionColumn('right-in-ltr', columns, 'right', 'rtl')).toBe(false)
  })

  it('treats the only column as the caption column', () => {
    expect(isWindowCaptionColumn('only', ['only'], 'left', 'rtl')).toBe(true)
    expect(isWindowCaptionColumn('only', ['only'], 'right', 'ltr')).toBe(true)
  })
})

describe('sidebarMeetsCaption', () => {
  it('meets the lights only when the rail start edge is the caption corner', () => {
    expect(sidebarMeetsCaption('left-in-ltr', columns, 'left', 'ltr')).toBe(true)
    expect(sidebarMeetsCaption('left-in-ltr', columns, 'right', 'ltr')).toBe(false)
    expect(sidebarMeetsCaption('left-in-ltr', columns, 'left', 'rtl')).toBe(false)
    expect(sidebarMeetsCaption('left-in-ltr', columns, 'right', 'rtl')).toBe(true)
    expect(sidebarMeetsCaption('right-in-ltr', columns, 'left', 'ltr')).toBe(false)
  })
})
