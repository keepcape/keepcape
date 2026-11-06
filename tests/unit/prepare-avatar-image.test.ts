import { describe, expect, it, vi } from 'vitest'
import type { IGlobalWorker } from '@/workers'
import { prepareAvatarImage } from '@/user-center/prepareAvatarImage'

const createWorker = (size: { width: number; height: number }, resized?: Blob) => {
  const resizeImage = vi.fn(async () => resized ?? new Blob(['resized'], { type: 'image/jpeg' }))
  return {
    worker: {
      getImageSize: vi.fn(async () => size),
      resizeImage,
    } as unknown as IGlobalWorker,
    resizeImage,
  }
}

describe('prepareAvatarImage', () => {
  it('keeps images that already fit in 256x256', async () => {
    const file = new File(['small'], 'face.png', { type: 'image/png' })
    const { worker, resizeImage } = createWorker({ width: 128, height: 200 })
    const result = await prepareAvatarImage(file, worker, file.name)
    expect(result.blob).toBe(file)
    expect(result.fileName).toBe('face.png')
    expect(resizeImage).not.toHaveBeenCalled()
  })

  it('downscales oversized images to fit 256x256 and uploads as jpeg', async () => {
    const file = new File(['large'], 'portrait.webp', { type: 'image/webp' })
    const resized = new Blob(['jpeg'], { type: 'image/jpeg' })
    const { worker, resizeImage } = createWorker({ width: 1024, height: 768 }, resized)
    const result = await prepareAvatarImage(file, worker, file.name)
    expect(resizeImage).toHaveBeenCalledWith(file, 256, 256, {
      quality: 0.9,
      mimetype: 'image/jpeg',
    })
    expect(result.blob).toBe(resized)
    expect(result.fileName).toBe('portrait.jpg')
  })
})
