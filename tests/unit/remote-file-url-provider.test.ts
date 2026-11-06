import { describe, expect, it, vi } from 'vitest'
import { FilePackage, OpenOptions } from '@foxycape/core/kernal'
import { RemoteFileUrlProvider } from '@/reader/RemoteFileUrlProvider'

const createOptions = (extra: Partial<OpenOptions>) => Object.assign(new OpenOptions(), extra)

describe('RemoteFileUrlProvider', () => {
  it('prefers the stored remoteResourceId over the local SHA-1', async () => {
    const getFilePackage = vi.fn(async () => {
      const pkg = new FilePackage()
      pkg.fileUrl = 'https://cdn.example/book.epub'
      return pkg
    })
    const provider = new RemoteFileUrlProvider({
      getResource: async () => ({ remoteResourceId: 'oss-9' }),
      getFilePackage,
    })

    const url = await provider.getUrl(createOptions({ id: 'simple-1' }))

    expect(getFilePackage).toHaveBeenCalledWith('oss-9')
    expect(url).toBeInstanceOf(FilePackage)
    expect((url as FilePackage).fileUrl).toBe('https://cdn.example/book.epub')
  })

  it('does not take a remote id from OpenOptions', async () => {
    const getFilePackage = vi.fn()
    const provider = new RemoteFileUrlProvider({
      getResource: async () => undefined,
      getFilePackage,
    })

    await expect(
      provider.getUrl(createOptions({ id: 'simple-1' })),
    ).resolves.toBeUndefined()
    expect(getFilePackage).not.toHaveBeenCalled()
  })

  it('does not send the local id to getFilePackage', async () => {
    const getFilePackage = vi.fn(async () => new FilePackage())
    const provider = new RemoteFileUrlProvider({
      getResource: async () => ({}),
      getFilePackage,
    })

    await expect(provider.getUrl(createOptions({ id: 'simple-1' }))).resolves.toBeUndefined()
    expect(getFilePackage).not.toHaveBeenCalled()
  })

  it('returns undefined when there is no remote identity', async () => {
    const getFilePackage = vi.fn()
    const provider = new RemoteFileUrlProvider({
      getResource: async () => ({}),
      getFilePackage,
    })

    await expect(provider.getUrl(createOptions({ id: 'simple-1' }))).resolves.toBeUndefined()
    expect(getFilePackage).not.toHaveBeenCalled()
  })
})
