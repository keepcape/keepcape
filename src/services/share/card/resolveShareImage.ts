import { getHostContext, hasHostContext } from '@/hostContext'

export type ShareImageSource = {
  filePath?: string
  thumbnail?: string
  imageUrl?: string
}

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

const dataUrlFromFile = async (filePath: string) => {
  if (!hasHostContext()) {
    return undefined
  }
  const blob = await getHostContext().fileVisitor.readFile(filePath)
  const dataUrl = await blobToDataUrl(blob)
  return dataUrl.startsWith('data:') ? dataUrl : undefined
}

/** Prefer the stored full image. A small preview or inline data URL is the fallback. */
export const resolveShareImage = async (
  image?: ShareImageSource,
): Promise<string | undefined> => {
  const filePath = image?.filePath?.trim()
  if (filePath) {
    try {
      const dataUrl = await dataUrlFromFile(filePath)
      if (dataUrl) {
        return dataUrl
      }
    } catch {
      // The preview can still stand in for a missing file.
    }
  }
  const thumbnail = image?.thumbnail?.trim()
  if (thumbnail) {
    return thumbnail
  }
  const imageUrl = image?.imageUrl?.trim()
  return imageUrl?.startsWith('data:') ? imageUrl : undefined
}
