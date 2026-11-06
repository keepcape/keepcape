import { describe, expect, it, vi } from 'vitest'
import { OfficialObjectBackend, buildJsonObjectPath } from '@/object-store'
import type { IOssUploader } from '@/oss'

describe('buildJsonObjectPath', () => {
  it('encodes table and key into a stable drive path', () => {
    expect(buildJsonObjectPath('marks', 'm1:ch')).toBe('KeepcapeSync/json/marks/m1%3Ach.json')
  })
})

describe('OfficialObjectBackend', () => {
  it('delegates file upload and exists to OSS', async () => {
    const upload = vi.fn(async () => ({ success: true, data: { fileUrl: 'https://cdn.example/a' } }))
    const exists = vi.fn(async () => ({ success: true }))
    const revokeContent = vi.fn(async () => ({ success: true, data: { currentFileLength: 10 } }))
    const backend = new OfficialObjectBackend({ upload, exists, revokeContent } as unknown as IOssUploader)
    const file = new Blob(['x'])

    await backend.uploadFile('a.jpg', file, 'cover')
    await backend.exists('covers/a.jpg', 2000)
    await backend.revokeContent?.('oss-9')

    expect(backend.kind).toBe('official')
    expect(backend.storesRowJson).toBe(false)
    expect(upload).toHaveBeenCalledWith('a.jpg', file, 'cover', undefined, undefined)
    expect(exists).toHaveBeenCalledWith('covers/a.jpg', 2000)
    expect(revokeContent).toHaveBeenCalledWith('oss-9')
  })

  it('does not store row JSON on the official object backend', async () => {
    const backend = new OfficialObjectBackend({
      upload: async () => ({ success: false }),
      exists: async () => ({}),
    } as unknown as IOssUploader)

    await expect(backend.putJson('marks', 'm1', { text: 'hi' })).rejects.toThrow(/synchronizer/)
    await expect(backend.getJson('marks', 'm1')).rejects.toThrow(/synchronizer/)
    await expect(backend.deleteJson('marks', 'm1')).rejects.toThrow(/synchronizer/)
  })
})
