import { describe, expect, it } from 'vitest'
import { createMarkAskAiDraft } from '@/components/reader-chrome/panels/createMarkAskAiDraft'
import type { Mark } from '@/services/mark/Mark'

const mark = (patch: Partial<Mark>): Mark => ({
  markId: 'm1',
  simpleId: 'book-1',
  type: 'drawline',
  text: '',
  styleName: 'mark_pen',
  contentRange: {
    kind: 'reflowable',
    start: { tagName: 'p', tagIndex: 0, textOffset: 0 },
    end: { tagName: 'p', tagIndex: 0, textOffset: 4 },
  },
  createdAt: 1,
  updatedAt: 1,
  ...patch,
})

describe('createMarkAskAiDraft', () => {
  it('sends highlight text as a citation and leaves notes out', async () => {
    const draft = await createMarkAskAiDraft(
      undefined,
      mark({
        text: 'The passage',
        url: 'c1.xhtml',
        navTitle: 'Chapter 1',
        navUrl: 'c1.xhtml',
        notes: [{ id: 'n1', content: 'my note', createdAt: 1, updatedAt: 1 }],
      }),
      'Book',
    )

    expect(draft?.images).toBeUndefined()
    expect(draft?.imageContext).toBeUndefined()
    expect(draft?.citation?.snippet).toBe('The passage')
    expect(draft?.citation?.navPointTitle).toBe('Chapter 1')
    expect(JSON.stringify(draft)).not.toContain('my note')
  })

  it('sends a collected image preview when the mark has no text', async () => {
    const draft = await createMarkAskAiDraft(
      undefined,
      mark({
        type: 'favorite',
        thumbnail: 'data:image/jpeg;base64,abc',
        imageUrl: 'https://example.com/figure.jpg',
        notes: [{ id: 'n1', content: 'caption note', createdAt: 1, updatedAt: 1 }],
      }),
      'Book',
    )

    expect(draft).toEqual({ images: ['data:image/jpeg;base64,abc'] })
  })

  it('puts alt text on the image context instead of a visible citation', async () => {
    const draft = await createMarkAskAiDraft(
      undefined,
      mark({
        type: 'favorite',
        text: 'A hill',
        thumbnail: 'data:image/jpeg;base64,abc',
      }),
      'Book',
    )

    expect(draft?.citation).toBeUndefined()
    expect(draft?.images).toEqual(['data:image/jpeg;base64,abc'])
    expect(draft?.imageContext).toBe('A hill')
  })

  it('returns nothing when there is no text and no usable image', async () => {
    const draft = await createMarkAskAiDraft(
      undefined,
      mark({ imageUrl: 'https://example.com/figure.jpg' }),
      'Book',
    )

    expect(draft).toBeUndefined()
  })
})
