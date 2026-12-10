import { describe, expect, it } from 'vitest'
import type { Mark } from '@/services/mark/Mark'
import type { IPdfRenderer } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfRenderer'
import {
  hydratePdfMarkLocation,
  playPdfContentRangeGotoAnimation,
} from '@/mediaTypes/pdf/marker/pdfMarkLocation'

const createRenderer = (): IPdfRenderer =>
  ({
    numberOfPages: 10,
    getDocuments: () => [
      {
        pageNumber: 2,
        url: '2.pdf',
        getContentContainer: () => undefined,
        getPageGeometry: () => undefined,
      },
    ],
    navPointProvider: {
      getNavPoint: async () => ({ url: 'toc-2', title: 'Page 2' }),
    },
    getPageView: () => undefined,
    buildDest: () => '[{"num":2,"gen":0},{"name":"XYZ"},0,0,0]',
  }) as unknown as IPdfRenderer

describe('hydratePdfMarkLocation', () => {
  it('assigns page url, progress, nav and pdfDest', async () => {
    const mark = {
      markId: 'm1',
      simpleId: 'book-1',
      type: 'drawline',
      text: 'hello',
      styleName: 'mark_pen',
      pageNumber: 2,
      contentRange: {
        kind: 'fixed',
        geometries: [
          {
            pageNumber: 2,
            width: 100,
            height: 100,
            shape: 'rect',
            coords: [1, 2, 3, 4],
            rotation: 0,
          },
        ],
      },
      createdAt: Date.parse('2026-01-01T00:00:00.000Z'),
      updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
    } as Mark

    await hydratePdfMarkLocation(createRenderer(), mark)

    expect(mark.url).toBe('2')
    expect(mark.progress).toBe(0.2)
    expect(mark.navUrl).toBe('toc-2')
    expect(mark.navTitle).toBe('Page 2')
    expect(mark.pdfDest).toBe('[{"num":2,"gen":0},{"name":"XYZ"},0,0,0]')
  })
})

describe('playPdfContentRangeGotoAnimation', () => {
  it('returns false when the page has no paint geometry', () => {
    const painted = playPdfContentRangeGotoAnimation(createRenderer(), {
      markId: 'cite-1',
      pageNumber: 2,
      contentRange: {
        kind: 'fixed',
        geometries: [
          {
            pageNumber: 2,
            width: 100,
            height: 100,
            shape: 'rect',
            coords: [1, 2, 3, 4],
            rotation: 0,
          },
        ],
      },
    })
    expect(painted).toBe(false)
  })
})
