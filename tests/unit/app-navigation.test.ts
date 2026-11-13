import { describe, expect, it } from 'vitest'
import { isAppDocumentUrl } from '../../src-electron/src/appNavigation'

describe('desktop app navigation', () => {
  it('keeps the packaged app and the local dev server', () => {
    expect(isAppDocumentUrl('keepcape://electron.localhost/bookshelf')).toBe(true)
    expect(isAppDocumentUrl('http://localhost:5173/bookshelf', 'http://localhost:5173')).toBe(true)
    expect(isAppDocumentUrl('https://docs.google.com/picker', 'http://localhost:5173')).toBe(false)
    expect(isAppDocumentUrl('https://reader.keepcape.com/google-drive-picker')).toBe(false)
    expect(isAppDocumentUrl('not a url')).toBe(false)
  })
})