import { describe, expect, it, vi } from 'vitest'
import { FilePackage } from '@foxycape/core/kernal'
import { FilePackageStore } from '@/reader/FilePackageStore'
import { ResponseCode } from '@/network/ApiConstants'
import { TableNames } from '@/stores/TableNames'

const createStore = (overrides?: {
  get?: ReturnType<typeof vi.fn>
  set?: ReturnType<typeof vi.fn>
  apiGet?: ReturnType<typeof vi.fn>
}) => {
  const kvGet = overrides?.get ?? vi.fn(async () => null)
  const kvSet = overrides?.set ?? vi.fn(async () => undefined)
  const apiGet = overrides?.apiGet ?? vi.fn()
  const store = new FilePackageStore({
    apiClient: { get: apiGet } as never,
    kv: { get: kvGet, set: kvSet } as never,
  })
  return { store, kvGet, kvSet, apiGet }
}

describe('FilePackageStore', () => {
  it('returns a cached package without calling the API', async () => {
    const { store, apiGet } = createStore({
      get: vi.fn(async () => ({ fileUrl: 'https://cdn.example/book.epub', extension: '.epub' })),
    })

    const filePackage = await store.get('oss-9')

    expect(filePackage).toBeInstanceOf(FilePackage)
    expect(filePackage?.fileUrl).toBe('https://cdn.example/book.epub')
    expect(apiGet).not.toHaveBeenCalled()
  })

  it('fetches, caches, and returns a FilePackage', async () => {
    const { store, kvSet, apiGet } = createStore({
      apiGet: vi.fn(async () => ({
        success: true,
        data: { fileUrl: 'https://cdn.example/book.epub', extension: '.epub' },
      })),
    })

    const filePackage = await store.get('oss-9')

    expect(filePackage).toBeInstanceOf(FilePackage)
    expect(filePackage?.fileUrl).toBe('https://cdn.example/book.epub')
    expect(kvSet).toHaveBeenCalledWith(
      TableNames.FilePackageTableName,
      'oss-9',
      expect.objectContaining({ fileUrl: 'https://cdn.example/book.epub' }),
    )
    expect(apiGet).toHaveBeenCalledWith('/reader/datafile/getfilepackage', { resourceId: 'oss-9' })
  })

  it('refetches when force is true', async () => {
    const apiGet = vi.fn(async () => ({
      success: true,
      data: { fileUrl: 'https://cdn.example/fresh.epub' },
    }))
    const { store } = createStore({
      get: vi.fn(async () => ({ fileUrl: 'https://cdn.example/stale.epub' })),
      apiGet,
    })

    const filePackage = await store.get('oss-9', true)

    expect(filePackage?.fileUrl).toBe('https://cdn.example/fresh.epub')
    expect(apiGet).toHaveBeenCalledOnce()
  })

  it('returns undefined on auth errors', async () => {
    const { store } = createStore({
      apiGet: vi.fn(async () => ({
        success: false,
        code: ResponseCode.NotLogin,
      })),
    })

    await expect(store.get('oss-9')).resolves.toBeUndefined()
  })

  it('throws file-not-found when the package is missing', async () => {
    const { store } = createStore({
      apiGet: vi.fn(async () => ({
        success: false,
        code: ResponseCode.InvalidPermission,
        description: 'You do not have permission',
      })),
    })

    await expect(store.get('oss-9')).rejects.toMatchObject({
      message: 'You do not have permission',
      code: 'file-not-found',
    })
  })
})
