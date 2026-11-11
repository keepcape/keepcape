import { describe, expect, it } from 'vitest'
import {
  pickResourceMoreButton,
  placeResourceMenu,
  type MenuAnchorBox,
  type MenuFrame,
} from '@/bookshelf/placeResourceMenu'

const frame: MenuFrame = { left: 8, top: 8, right: 392, bottom: 700 }

const anchor = (box: Partial<MenuAnchorBox> = {}): MenuAnchorBox => ({
  left: 300,
  top: 200,
  right: 324,
  bottom: 224,
  ...box,
})

describe('placeResourceMenu', () => {
  it('aligns the menu to the button and shifts it left when the right edge would clip', () => {
    const placed = placeResourceMenu(anchor({ right: 380 }), { width: 220, height: 120 }, frame, 6)
    expect(placed.left + 220).toBeLessThanOrEqual(frame.right)
    expect(placed.left).toBe(380 - 220)
    expect(placed.openAbove).toBe(false)
    expect(placed.top).toBe(230)
    expect(placed.maxHeight).toBeUndefined()
  })

  it('pins a menu wider than the screen to the left safe edge', () => {
    const placed = placeResourceMenu(anchor({ right: 380 }), { width: 500, height: 80 }, frame, 6)
    expect(placed.left).toBe(frame.left)
    expect(placed.maxWidth).toBe(frame.right - frame.left)
  })

  it('opens above the button when the measured height does not fit below', () => {
    const placed = placeResourceMenu(
      anchor({ top: 620, bottom: 644 }),
      { width: 208, height: 280 },
      frame,
      6,
    )
    expect(placed.openAbove).toBe(true)
    expect(placed.top).toBe(620 - 6 - 280)
    expect(placed.maxHeight).toBeUndefined()
  })

  it('pins to the safe top and scrolls when the menu is taller than the viewport', () => {
    const placed = placeResourceMenu(anchor(), { width: 208, height: 900 }, frame, 6)
    expect(placed.openAbove).toBe(false)
    expect(placed.top).toBe(frame.top)
    expect(placed.maxHeight).toBe(frame.bottom - frame.top)
  })
})

describe('pickResourceMoreButton', () => {
  const mountPair = () => {
    const hidden = document.createElement('div')
    hidden.setAttribute('inert', '')
    const hiddenButton = document.createElement('button')
    hidden.append(hiddenButton)
    const shown = document.createElement('div')
    const shownButton = document.createElement('button')
    shown.append(shownButton)
    document.body.append(hidden, shown)
    return {
      hiddenButton,
      shownButton,
      remove: () => {
        hidden.remove()
        shown.remove()
      },
    }
  }

  it('returns the button outside an inert ancestor', () => {
    const { hiddenButton, shownButton, remove } = mountPair()
    expect(pickResourceMoreButton([hiddenButton, shownButton])).toBe(shownButton)
    remove()
  })

  it('picks the visible button closest to the click', () => {
    const near = document.createElement('button')
    const far = document.createElement('button')
    near.getBoundingClientRect = () => new DOMRect(300, 200, 24, 24)
    far.getBoundingClientRect = () => new DOMRect(10, 10, 24, 24)
    expect(
      pickResourceMoreButton([far, near], { left: 300, top: 200, right: 324, bottom: 224 }),
    ).toBe(near)
  })
})
