import { describe, expect, it, vi } from 'vitest'
import { OSS_STORAGE_FULL_CODE, OssUploader } from '@/oss'
import type { IApiClient } from '@/network/IApiClient'
import type { IGlobalWorker } from '@/workers'

const createWorker = (): IGlobalWorker =>
  ({
    computeMd5: async () => 'md5-token',
    computeFileHash: async () => 'sha1-id',
    computeHashes: async () => ['md5-token', 'sha1-id'],
  }) as IGlobalWorker

describe('OssUploader', () => {
  it('skips the form post when the object already exists', async () => {
    const post = vi.fn(async (method: string) => {
      if (method === '/reader/oss/getpolicy') {
        return {
          success: true,
          data: {
            fileUrl: 'https://cdn.example/file.epub',
            fileCdnUrl: 'https://cdn.example/file.epub',
            requireUpload: false,
          },
        }
      }
      throw new Error(`unexpected post ${method}`)
    })
    const uploader = new OssUploader({
      apiClient: { post } as unknown as IApiClient,
      globalWorker: createWorker(),
    })

    const result = await uploader.upload('book.epub', new Blob(['abc']), 'content')

    expect(post).toHaveBeenCalledTimes(1)
    expect(result.success).toBe(true)
    expect(result.data).toMatchObject({
      fileUrl: 'https://cdn.example/file.epub',
      fileToken: 'md5-token',
      clientResourceId: 'sha1-id',
    })
  })

  it('posts a signed form to the OSS host when upload is required', async () => {
    const post = vi.fn(async (method: string, data: unknown, _sign?: boolean, files?: unknown) => {
      if (method === '/reader/oss/getpolicy') {
        return {
          success: true,
          data: {
            host: 'https://oss.example',
            accessid: 'AKID',
            policy: 'policy-body',
            signature: 'sig',
            key: 'covers/a.jpg',
            callback: 'cb',
            expire: '1',
            requireUpload: true,
            variables: { 'x:uid': '7' },
          },
        }
      }
      if (method === 'https://oss.example') {
        return {
          status: 'ok',
          width: 250,
          height: 250,
          resourceId: 88,
        }
      }
      throw new Error(`unexpected post ${method}`)
    })
    const uploader = new OssUploader({
      apiClient: { post } as unknown as IApiClient,
      globalWorker: createWorker(),
    })
    const file = new Blob(['cover-bytes'])

    const result = await uploader.upload('cover.jpg', file, 'cover')

    expect(post).toHaveBeenCalledTimes(2)
    const [, form, signed, files] = post.mock.calls[1]
    expect(signed).toBe(false)
    expect(form).toMatchObject({
      OSSAccessKeyId: 'AKID',
      policy: 'policy-body',
      signature: 'sig',
      key: 'covers/a.jpg',
      callback: 'cb',
      'x:uid': '7',
    })
    expect(files).toEqual([{ file, fileName: 'cover.jpg', name: 'file' }])
    expect(result.data).toMatchObject({
      width: 250,
      height: 250,
      resourceId: 88,
      fileToken: 'md5-token',
    })
  })

  it('returns the storage-full code from getpolicy', async () => {
    const uploader = new OssUploader({
      apiClient: {
        post: async () => ({
          success: false,
          code: OSS_STORAGE_FULL_CODE,
          description: 'full',
        }),
      } as unknown as IApiClient,
      globalWorker: createWorker(),
    })

    const result = await uploader.upload('book.epub', new Blob(['abc']), 'content')

    expect(result).toEqual({
      success: false,
      code: OSS_STORAGE_FULL_CODE,
      description: 'full',
    })
  })

  it('revokes official content and returns the updated quota', async () => {
    const post = vi.fn(async () => ({
      success: true,
      data: { currentFileLength: 120 },
    }))
    const uploader = new OssUploader({
      apiClient: { post } as unknown as IApiClient,
      globalWorker: createWorker(),
    })

    const result = await uploader.revokeContent('oss-9')

    expect(post).toHaveBeenCalledWith(
      '/reader/oss/revokecontent',
      { remoteResourceIds: 'oss-9' },
      true,
      undefined,
      undefined,
    )
    expect(result).toEqual({
      success: true,
      description: undefined,
      code: undefined,
      data: { currentFileLength: 120 },
    })
  })

  it('returns a failure when revokecontent is unsuccessful', async () => {
    const uploader = new OssUploader({
      apiClient: {
        post: async () => ({
          success: false,
          description: 'busy',
        }),
      } as unknown as IApiClient,
      globalWorker: createWorker(),
    })

    const result = await uploader.revokeContent('oss-9')

    expect(result.success).toBe(false)
    expect(result.description).toBe('busy')
  })

  it('checks object existence', async () => {
    const get = vi.fn(async () => ({ success: true, data: true }))
    const uploader = new OssUploader({
      apiClient: { get } as unknown as IApiClient,
      globalWorker: createWorker(),
    })

    await uploader.exists('covers/a.jpg', 3000)

    expect(get).toHaveBeenCalledWith(
      '/reader/oss/exists',
      { key: 'covers/a.jpg' },
      false,
      { timeout: 3000 },
    )
  })
})
