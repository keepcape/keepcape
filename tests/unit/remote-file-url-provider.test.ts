import { describe, expect, it, vi } from 'vitest'
import { FilePackage, OpenOptions } from '@foxycape/core/kernal'
import type { IFilePackageProvider } from '@/reader/IFilePackageProvider'
import { RemoteFileUrlProvider } from '@/reader/RemoteFileUrlProvider'

const createOptions = (extra: Partial<OpenOptions>) => Object.assign(new OpenOptions(), extra)

const createFilePackages = (
  get: IFilePackageProvider['get'] = vi.fn(),
): IFilePackageProvider => ({ get })

describe('RemoteFileUrlProvider', () => {
  it('prefers the stored remoteResourceId over the local SHA-1', async () => {
    const filePackages = createFilePackages(async () => {
      const pkg = new FilePackage()
      pkg.fileUrl = 'https://cdn.example/book.epub'
      return pkg
    })
    const get = vi.spyOn(filePackages, 'get')
    const provider = new RemoteFileUrlProvider({
      getResource: async () => ({ remoteResourceId: 'oss-9' }),
      filePackages,
    })

    const url = await provider.getUrl(createOptions({ id: 'simple-1' }))

    expect(get).toHaveBeenCalledWith('oss-9')
    expect(url).toBeInstanceOf(FilePackage)
    expect((url as FilePackage).fileUrl).toBe('https://cdn.example/book.epub')
  })

  it('does not take a remote id from OpenOptions', async () => {
    const filePackages = createFilePackages()
    const get = vi.spyOn(filePackages, 'get')
    const provider = new RemoteFileUrlProvider({
      getResource: async () => undefined,
      filePackages,
    })

    await expect(
      provider.getUrl(createOptions({ id: 'simple-1' })),
    ).resolves.toBeUndefined()
    expect(get).not.toHaveBeenCalled()
  })

  it('does not send the local id to the package provider', async () => {
    const filePackages = createFilePackages(async () => new FilePackage())
    const get = vi.spyOn(filePackages, 'get')
    const provider = new RemoteFileUrlProvider({
      getResource: async () => ({}),
      filePackages,
    })

    await expect(provider.getUrl(createOptions({ id: 'simple-1' }))).resolves.toBeUndefined()
    expect(get).not.toHaveBeenCalled()
  })

  it('returns undefined when there is no remote identity', async () => {
    const filePackages = createFilePackages()
    const get = vi.spyOn(filePackages, 'get')
    const provider = new RemoteFileUrlProvider({
      getResource: async () => ({}),
      filePackages,
    })

    await expect(provider.getUrl(createOptions({ id: 'simple-1' }))).resolves.toBeUndefined()
    expect(get).not.toHaveBeenCalled()
  })
})
