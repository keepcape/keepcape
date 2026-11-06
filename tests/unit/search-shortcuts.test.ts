import { describe, expect, it } from 'vitest'
import { isFindShortcut, isShortcutFormField } from '@/services/search/SearchShortcutController'

const keyEvent = (init: KeyboardEventInit) => new KeyboardEvent('keydown', init)

describe('search shortcuts', () => {
  it('matches Ctrl/Cmd+F and ignores Shift/Alt variants', () => {
    expect(isFindShortcut(keyEvent({ key: 'f', ctrlKey: true }))).toBe(true)
    expect(isFindShortcut(keyEvent({ key: 'F', metaKey: true, code: 'KeyF' }))).toBe(true)
    expect(isFindShortcut(keyEvent({ key: 'f', ctrlKey: true, shiftKey: true }))).toBe(false)
    expect(isFindShortcut(keyEvent({ key: 'f', ctrlKey: true, altKey: true }))).toBe(false)
    expect(isFindShortcut(keyEvent({ key: 'g', ctrlKey: true }))).toBe(false)
  })

  it('detects form fields without relying on realm HTMLElement', () => {
    expect(isShortcutFormField({ tagName: 'INPUT' })).toBe(true)
    expect(isShortcutFormField({ tagName: 'TEXTAREA' })).toBe(true)
    expect(isShortcutFormField({ tagName: 'SELECT' })).toBe(true)
    expect(isShortcutFormField({ isContentEditable: true, tagName: 'DIV' })).toBe(true)
    expect(isShortcutFormField({ tagName: 'P' })).toBe(false)
    expect(isShortcutFormField(null)).toBe(false)
  })
})
