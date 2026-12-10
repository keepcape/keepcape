import { describe, expect, it } from 'vitest'
import { MARK_HIGHLIGHT_ID_ATTR } from '@/services/mark/MarkConstants'
import {
  playHtmlGotoAnimation,
  resolveHtmlGotoAnimationDelayMs,
} from '@/mediaTypes/html/marker/HtmlTextHighlighter'

describe('html goto animation', () => {
  it('continues a pulse with a negative delay instead of restarting', () => {
    const el = document.createElement('div')
    el.setAttribute(MARK_HIGHLIGHT_ID_ATTR, 'mark-1')
    document.body.appendChild(el)
    playHtmlGotoAnimation([el])

    const delay = resolveHtmlGotoAnimationDelayMs('mark-1')
    expect(delay).toBeDefined()
    expect(delay).toBeLessThanOrEqual(0)
    expect(delay).toBeGreaterThan(-50)
    expect(resolveHtmlGotoAnimationDelayMs('missing')).toBeUndefined()
    el.remove()
  })
})
