import { convertBufferToDataUrl } from '@foxycape/core/kernal/common/buffer'
import type { ContentRange } from '@foxycape/core/kernal/ContentRange'
import type { IMarker } from '@/services/mark/IMarker'
import type { Mark } from '@/services/mark/Mark'
import { getHostContext, hasHostContext } from '@/hostContext'
import { sanitizeFileName } from '@/fileVisitor'
import type { IFileVisitor } from '@/fileVisitor'

export const COLLECTED_IMAGES_DIR = 'collected-images'
export const FAVORITE_MARK_TYPE = 'favorite'

let activeMarker: IMarker | null = null

export const setActiveMarker = (marker: IMarker | null) => {
  activeMarker = marker
}

export const getActiveMarker = () => activeMarker

const resolveFileVisitor = (): IFileVisitor | undefined => {
  if (!hasHostContext()) {
    return undefined
  }
  const { fileVisitor } = getHostContext()
  return fileVisitor.supportFileSystem() ? fileVisitor : undefined
}

const extensionFromBlob = (blob: Blob, nameHint?: string) => {
  const type = blob.type.toLowerCase()
  if (type.includes('png')) {
    return 'png'
  }
  if (type.includes('gif')) {
    return 'gif'
  }
  if (type.includes('webp')) {
    return 'webp'
  }
  if (type.includes('jpeg') || type.includes('jpg')) {
    return 'jpg'
  }
  const fromName = nameHint?.match(/\.([a-z0-9]+)(?:\?|#|$)/i)?.[1]
  return fromName?.toLowerCase() || 'jpg'
}

export const buildCollectedThumbnail = async (blob: Blob) => {
  const resized = await getHostContext().globalWorker.resizeImage(blob, 150, 150, {
    quality: 0.9,
    mimetype: 'image/jpeg',
  })
  if (!resized || resized.size <= 0) {
    return undefined
  }
  return convertBufferToDataUrl(resized)
}

export const saveCollectedImage = async (
  blob: Blob,
  simpleId: string,
  markId: string,
  nameHint?: string,
) => {
  const fileVisitor = resolveFileVisitor()
  if (!fileVisitor) {
    return undefined
  }
  const ext = extensionFromBlob(blob, nameHint)
  const path = `${COLLECTED_IMAGES_DIR}/${sanitizeFileName(simpleId)}/${sanitizeFileName(markId)}.${ext}`
  return fileVisitor.saveFile(blob, path, { opfs: true })
}

export const deleteCollectedImage = async (filePath?: string) => {
  if (!filePath) {
    return
  }
  const fileVisitor = resolveFileVisitor()
  if (!fileVisitor) {
    return
  }
  try {
    await fileVisitor.deleteFile(filePath)
  } catch {
    // Missing files are fine.
  }
}

export const findCollectedImageMark = async (
  marker: IMarker,
  imageUrl: string,
  docUrl?: string,
) => {
  const marks = await marker.getMarks({ types: [FAVORITE_MARK_TYPE] })
  return marks.find((mark) => {
    if (mark.imageUrl !== imageUrl) {
      return false
    }
    if (!docUrl) {
      return true
    }
    return !mark.url || mark.url === docUrl
  })
}

export const isImageCollected = async (imageUrl: string, docUrl?: string) => {
  const marker = getActiveMarker()
  if (!marker || !imageUrl) {
    return false
  }
  return !!(await findCollectedImageMark(marker, imageUrl, docUrl))
}

export const toggleCollectedImage = async (input: {
  imageUrl: string
  docUrl?: string
  blob: Blob
  target: Range
  contentRange?: ContentRange
  text?: string
  nameHint?: string
}): Promise<{ collected: boolean; mark: Mark | null }> => {
  const marker = getActiveMarker()
  if (!marker) {
    throw new Error('Marker is not ready')
  }
  const existing = await findCollectedImageMark(marker, input.imageUrl, input.docUrl)
  if (existing) {
    const fileVisitor = resolveFileVisitor()
    const fileExists = existing.filePath && fileVisitor
      ? await fileVisitor.exists(existing.filePath).catch(() => false)
      : false
    if (fileExists) {
      await marker.deleteMark(existing.markId)
      return { collected: false, mark: existing }
    }
    const thumbnail = await buildCollectedThumbnail(input.blob)
    const filePath = await saveCollectedImage(
      input.blob,
      existing.simpleId,
      existing.markId,
      input.nameHint,
    )
    existing.thumbnail = thumbnail ?? existing.thumbnail
    existing.filePath = filePath
    await marker.updateMark(existing.markId, existing)
    return { collected: true, mark: existing }
  }
  const thumbnail = await buildCollectedThumbnail(input.blob)
  const mark = await marker.createMark({
    type: FAVORITE_MARK_TYPE,
    text: input.text ?? '',
    target: input.target,
    styleName: 'mark_pen',
    imageUrl: input.imageUrl,
    thumbnail,
    contentRange: input.contentRange,
    url: input.docUrl,
  })
  if (!mark) {
    return { collected: false, mark: null }
  }
  const filePath = await saveCollectedImage(input.blob, mark.simpleId, mark.markId, input.nameHint)
  if (filePath) {
    mark.filePath = filePath
    await marker.updateMark(mark.markId, mark)
  }
  return { collected: true, mark }
}
