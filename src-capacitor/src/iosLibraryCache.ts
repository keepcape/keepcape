import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { sanitizeFileName } from '@/fileVisitor/sanitizeFileName'

const segmentSize = 2 * 1024 * 1024

export const isCapacitorIos = () => Capacitor.getPlatform() === 'ios'

const blobToBase64 = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      resolve(result.split(',')[1] ?? '')
    }
    reader.onerror = () => reject(reader.error ?? new Error('Unable to read file'))
    reader.readAsDataURL(blob)
  })

/** Write one copy under Library/Caches. Returns the file URL, or empty when nothing was written. */
export const copyBlobToIosLibraryCaches = async (data: Blob, fileName: string) => {
  if (!data.size) {
    return ''
  }
  const safeName = sanitizeFileName(fileName).replace(/[\\/]/g, '') || 'book'
  const relative = `${crypto.randomUUID()}/${safeName}`
  let offset = 0
  while (offset < data.size) {
    const end = Math.min(offset + segmentSize, data.size)
    const chunk = await blobToBase64(data.slice(offset, end))
    if (offset === 0) {
      await Filesystem.writeFile({
        path: relative,
        data: chunk,
        directory: Directory.Cache,
        recursive: true,
      })
    } else {
      await Filesystem.appendFile({
        path: relative,
        data: chunk,
        directory: Directory.Cache,
      })
    }
    offset = end
  }
  const uri = await Filesystem.getUri({
    path: relative,
    directory: Directory.Cache,
  })
  return uri.uri ?? ''
}
