import { describe, expect, it } from 'vitest'
import { findScrollParent, shouldPlaceMenuAbove } from '@/composables/findScrollParent'

describe('findScrollParent', () => {
  it('skips overflow hidden clippers and uses the scrollport', () => {
    const scroller = document.createElement('div')
    scroller.style.overflowY = 'auto'
    scroller.style.height = '400px'
    const clipper = document.createElement('div')
    clipper.style.overflow = 'hidden'
    clipper.style.height = '80px'
    const trigger = document.createElement('button')
    clipper.append(trigger)
    scroller.append(clipper)
    document.body.append(scroller)
    expect(findScrollParent(trigger)).toBe(scroller)
    scroller.remove()
  })
})

describe('shouldPlaceMenuAbove', () => {
  it('opens below when the scrollport still has room', () => {
    const scroller = document.createElement('div')
    scroller.style.overflowY = 'auto'
    const clipper = document.createElement('div')
    clipper.style.overflow = 'hidden'
    const trigger = document.createElement('button')
    clipper.append(trigger)
    scroller.append(clipper)
    document.body.append(scroller)
    scroller.getBoundingClientRect = () =>
      ({ top: 0, bottom: 400, left: 0, right: 300, width: 300, height: 400, x: 0, y: 0, toJSON: () => ({}) })
    trigger.getBoundingClientRect = () =>
      ({ top: 40, bottom: 68, left: 8, right: 36, width: 28, height: 28, x: 8, y: 40, toJSON: () => ({}) })
    expect(shouldPlaceMenuAbove(trigger, 80, 4)).toBe(false)
    expect(shouldPlaceMenuAbove(trigger, 400, 4)).toBe(true)
    scroller.remove()
  })
})
