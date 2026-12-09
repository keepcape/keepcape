import { describe, expect, it } from 'vitest'
import { isImageFileName, numberedFileName, getUniqueSavePath } from '@/fileVisitor/visibleSave'

describe('visible save names', () => {
  it('treats picture extensions as images', () => {
    expect(isImageFileName('Keepcape.PNG')).toBe(true)
    expect(isImageFileName('notes.md')).toBe(false)
    expect(isImageFileName('archive.tar.gz')).toBe(false)
  })

  it('picks the next free name before the extension', async () => {
    const taken = new Set(['/Pictures/Keepcape/photo.png', '/Pictures/Keepcape/photo (2).png'])
    const saved = await getUniqueSavePath('/Pictures/Keepcape', 'photo.png', '/', async (path) => taken.has(path))
    expect(numberedFileName('photo.png', 3)).toBe('photo (3).png')
    expect(saved).toBe('/Pictures/Keepcape/photo (3).png')
  })
})
