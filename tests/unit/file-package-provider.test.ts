import { describe, expect, it, vi } from 'vitest'
import { FilePackage } from '@foxycape/core/kernal'
import { FilePackageProvider } from '@/reader/FilePackageProvider'
import { ResponseCode } from '@/api/ApiConstants'

const createProvider = (apiGet = vi.fn()) => {
  const provider = new FilePackageProvider({
    apiClient: { get: apiGet } as never,
  })
  return { provider, apiGet }
}

describe('FilePackageProvider', () => {
  it('requests a fresh package instead of reading a stored download url', async () => {
    const { provider, apiGet } = createProvider(
      vi.fn(async () => ({
        success: true,
        data: { fileUrl: 'https://cdn.example/fresh.epub', extension: '.epub' },
      })),
    )

    const filePackage = await provider.get('oss-9')

    expect(filePackage).toBeInstanceOf(FilePackage)
    expect(filePackage?.fileUrl).toBe('https://cdn.example/fresh.epub')
    expect(apiGet).toHaveBeenCalledWith('/reader/datafile/getfilepackage', { resourceId: 'oss-9' })
  })

  it('requests the package again when force is set', async () => {
    const { provider, apiGet } = createProvider(
      vi.fn(async () => ({
        success: true,
        data: { fileUrl: 'https://cdn.example/fresh.epub' },
      })),
    )

    const filePackage = await provider.get('oss-9', true)

    expect(filePackage?.fileUrl).toBe('https://cdn.example/fresh.epub')
    expect(apiGet).toHaveBeenCalledOnce()
  })

  it('returns undefined on auth errors', async () => {
    const { provider } = createProvider(
      vi.fn(async () => ({
        success: false,
        code: ResponseCode.NotLogin,
      })),
    )

    await expect(provider.get('oss-9')).resolves.toBeUndefined()
  })

  it('throws file-not-found when the package is missing', async () => {
    const { provider } = createProvider(
      vi.fn(async () => ({
        success: false,
        code: ResponseCode.InvalidPermission,
        description: 'You do not have permission',
      })),
    )

    await expect(provider.get('oss-9')).rejects.toMatchObject({
      message: 'You do not have permission',
      code: 'file-not-found',
    })
  })
})
