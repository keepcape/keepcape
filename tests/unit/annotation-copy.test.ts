import { describe, expect, it, vi } from 'vitest'
import {
  annotationCopyPayload,
  copyAnnotationText,
} from '@/export/annotationCopy'
import {
  buildAnnotationMarkdown,
  buildAnnotationPlainText,
  type AnnotationExportItem,
} from '@/export/annotationMarkdown'
import { chooseExportImage } from '@/export/mapAnnotationItems'

const options = {
  includeIcon: true,
  includeTime: false,
  includeLocation: false,
}

const copy = {
  other: 'Other',
  page: (page: number) => `Page ${page}`,
}

const imageItem = (patch: Partial<AnnotationExportItem> & Pick<AnnotationExportItem, 'id' | 'text'>): AnnotationExportItem => ({
  kind: 'highlight',
  imageDataUrl: 'data:image/jpeg;base64,aaa',
  ...patch,
})

describe('chooseExportImage', () => {
  it('uses the thumbnail instead of the full file', () => {
    expect(chooseExportImage({
      thumbnail: 'data:image/jpeg;base64,thumb',
      filePath: 'collected-images/book/mark.jpg',
      imageUrl: 'data:image/png;base64,full',
    })).toEqual({ kind: 'thumbnail', value: 'data:image/jpeg;base64,thumb' })
  })

  it('reads the file only when there is no thumbnail', () => {
    expect(chooseExportImage({
      filePath: 'collected-images/book/mark.jpg',
      imageUrl: 'https://example.com/a.jpg',
    })).toEqual({ kind: 'file', path: 'collected-images/book/mark.jpg' })
  })

  it('keeps a data url when no thumbnail or file is stored', () => {
    expect(chooseExportImage({
      imageUrl: 'data:image/png;base64,full',
    })).toEqual({ kind: 'dataUrl', value: 'data:image/png;base64,full' })
  })

  it('ignores a remote image url', () => {
    expect(chooseExportImage({ imageUrl: 'https://example.com/a.jpg' })).toBeUndefined()
  })
})

describe('annotation copy payload', () => {
  it('copies markdown when an image-only item has no plain text', () => {
    const markdown = buildAnnotationMarkdown(
      [imageItem({ id: 'img', text: '' })],
      [],
      options,
      copy,
    )
    expect(annotationCopyPayload({ mode: 'plain', plain: '', markdown })).toContain(
      '![](data:image/jpeg;base64,aaa)',
    )
  })

  it('keeps plain text when the item also has words', () => {
    const items = [imageItem({ id: 'both', text: 'Quoted' })]
    const plain = buildAnnotationPlainText(items, [], options, copy)
    const markdown = buildAnnotationMarkdown(items, [], options, copy)
    expect(annotationCopyPayload({ mode: 'plain', plain, markdown })).toBe(plain.trim())
    expect(annotationCopyPayload({ mode: 'plain', plain, markdown })).not.toContain('data:image')
  })
})

describe('copyAnnotationText', () => {
  it('drops the data-url image when the clipboard rejects it and keeps the text', async () => {
    const items = [imageItem({
      id: 'both',
      text: 'Quoted',
      icon: { name: 'favorite', color: '#ff5722' },
    })]
    const markdown = buildAnnotationMarkdown(items, [], options, copy)
    const writes: string[] = []
    const write = async (value: string) => {
      writes.push(value)
      if (value.includes('data:image')) {
        throw new Error('too large')
      }
      return true
    }
    await expect(copyAnnotationText(markdown, write)).resolves.toBe(true)
    expect(writes).toHaveLength(2)
    expect(writes[1]).toContain('Quoted')
    expect(writes[1]).not.toContain('data:image')
  })

  it('fails when the clipboard rejects an image and no text remains', async () => {
    const write = vi.fn(async () => false)
    await expect(copyAnnotationText('![](data:image/png;base64,aaaa)', write)).resolves.toBe(false)
    expect(write).toHaveBeenCalledTimes(1)
  })
})
