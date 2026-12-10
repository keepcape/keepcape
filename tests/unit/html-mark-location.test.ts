import { describe, expect, it } from 'vitest'
import type { Mark } from '@/services/mark/Mark'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { hydrateHtmlMarkLocation } from '@/mediaTypes/html/marker/htmlMarkLocation'

const createRenderer = (): IHtmlRenderer =>
  ({
    progressTracker: {
      getPercentage: async () => 0.42,
    },
    navPointProvider: {
      getNavPoint: async () => ({ url: 'nav.xhtml', title: 'Chapter 1' }),
    },
  }) as unknown as IHtmlRenderer

describe('hydrateHtmlMarkLocation', () => {
  it('assigns progress and nav fields from the renderer', async () => {
    const root = document.createElement('div')
    const paragraph = document.createElement('p')
    paragraph.textContent = 'hello'
    root.appendChild(paragraph)
    document.body.appendChild(root)
    const range = document.createRange()
    range.setStart(paragraph.firstChild!, 0)
    range.setEnd(paragraph.firstChild!, 5)
    const mark = {
      markId: 'm1',
      simpleId: 'book-1',
      type: 'drawline',
      text: 'hello',
      styleName: 'mark_pen',
      url: 'ch.xhtml',
      contentRange: {
        kind: 'reflowable',
        start: { tagName: 'p', tagIndex: 0, textOffset: 0 },
        end: { tagName: 'p', tagIndex: 0, textOffset: 5 },
      },
      createdAt: Date.parse('2026-01-01T00:00:00.000Z'),
      updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
    } as Mark

    await hydrateHtmlMarkLocation(createRenderer(), mark, 'ch.xhtml', range)

    expect(mark.progress).toBe(0.42)
    expect(mark.navUrl).toBe('nav.xhtml')
    expect(mark.navTitle).toBe('Chapter 1')
    root.remove()
  })
})
