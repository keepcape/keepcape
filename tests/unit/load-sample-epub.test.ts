import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadSampleEpubFile } from '@/reader/openSource'

describe('loadSampleEpubFile', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads the imported asset as a file instead of a root path', async () => {
    const fetchMock = vi.fn(async () => new Response(new Blob(['epub-bytes'])))
    vi.stubGlobal('fetch', fetchMock)

    const file = await loadSampleEpubFile()

    expect(file).toBeInstanceOf(File)
    expect(file.name).toBe('sample.epub')
    expect(file.name.startsWith('/')).toBe(false)
    expect(fetchMock).toHaveBeenCalledOnce()
    const requested = String(fetchMock.mock.calls[0]?.[0] ?? '')
    expect(requested.startsWith('/')).toBe(false)
    expect(requested).toMatch(/^https?:\/\//)
  })
})
