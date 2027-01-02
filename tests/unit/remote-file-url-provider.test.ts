import { describe, expect, it, vi } from 'vitest'
import { FilePackage, OpenOptions, type ILocale } from '@foxycape/core/kernal'
import { MemoryFileStorage } from '@/data-sync/MemoryFileStorage'
import { createRemoteFileUrlProvider } from '@/reader/RemoteFileUrlProvider'
import { WebFileUrlParser } from '@/reader/WebFileUrlParser'
import { createSyncedBook, syncedFilePath } from '../testSyncFile'

const createOptions = (extra: Partial<OpenOptions>) => Object.assign(new OpenOptions(), extra)

const setup = async () => {
  const book = await createSyncedBook()
  const parser = new WebFileUrlParser({} as never, {} as never, {} as ILocale, [], book.filePackages)
  return { ...book, provider: createRemoteFileUrlProvider(parser) }
}

describe('RemoteFileUrlProvider', () => {
  it('describes a synced book through the parser provider without downloading it', async () => {
    const { provider, download } = await setup()

    const url = await provider.getUrl(createOptions({ id: 'simple-1' }))

    expect(url).toBeInstanceOf(FilePackage)
    expect(url).toMatchObject({
      id: 'simple-1',
      extension: '.epub',
      fileName: 'book.epub',
      fileSize: 11,
    })
    expect(url?.fileUrl).toMatch(/^https:\/\/.+\.epub$/)
    expect(download).not.toHaveBeenCalled()
  })

  it('returns undefined without an id or a bookshelf row', async () => {
    const { provider } = await setup()

    await expect(provider.getUrl(createOptions({}))).resolves.toBeUndefined()
    await expect(provider.getUrl(createOptions({ id: 'other' }))).resolves.toBeUndefined()
  })

  it('ignores a book that only has a legacy remote id', async () => {
    const { provider, resource } = await setup()
    resource.filePath = undefined
    resource.remoteResourceId = 'oss-9'

    await expect(provider.getUrl(createOptions({ id: 'simple-1' }))).resolves.toBeUndefined()
  })

  it('returns undefined when the parser has no package provider', async () => {
    const provider = createRemoteFileUrlProvider({ parse: vi.fn() })

    await expect(provider.getUrl(createOptions({ id: 'simple-1' }))).resolves.toBeUndefined()
  })
})

describe('SyncFilePackageProvider', () => {
  it('downloads from the storage of the current sync source', async () => {
    const { filePackages, current } = await createSyncedBook()
    const next = new MemoryFileStorage()
    await next.writeText(syncedFilePath, 'next-source')
    current.files = next

    expect(await (await filePackages.download('simple-1')).text()).toBe('next-source')
  })

  it('reports a missing remote file as file-not-found', async () => {
    const { filePackages, files } = await createSyncedBook()
    await files.deleteFile(syncedFilePath)

    await expect(filePackages.download('simple-1')).rejects.toMatchObject({ code: 'file-not-found' })
  })

  it('reports progress', async () => {
    const { filePackages } = await createSyncedBook()
    const fileDownloadingCallback = vi.fn(async () => undefined)

    await filePackages.download('simple-1', { fileDownloadingCallback })

    expect(fileDownloadingCallback.mock.calls).toEqual([
      [11, 11, false],
      [11, 11, true],
    ])
  })

  it('cancels a stalled stream when aborted', async () => {
    const { filePackages, download } = await createSyncedBook()
    const cancel = vi.fn()
    download.mockResolvedValueOnce(new ReadableStream<Uint8Array>({ cancel }))
    const abortController = new AbortController()

    const pending = filePackages.download('simple-1', { abortController })
    await vi.waitFor(() => expect(download).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 0))
    abortController.abort()

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
    expect(cancel).toHaveBeenCalled()
  })

  it('stops waiting for the storage response when aborted', async () => {
    const { filePackages, download } = await createSyncedBook()
    download.mockReturnValueOnce(new Promise(() => undefined))
    const abortController = new AbortController()

    const pending = filePackages.download('simple-1', { abortController })
    await vi.waitFor(() => expect(download).toHaveBeenCalled())
    abortController.abort()

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  })
})
