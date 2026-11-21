import type { Mark } from '@/mark/Mark'
import { getNotes } from '@/mark/Mark'
import type { TranslateMark } from '@/services/translator'
import type { ExplainMark } from '@/fulltext-translate/unstuck/explainMark'
import type { LookupMark } from '@/fulltext-translate/unstuck/lookupMark'
import { getHostContext, hasHostContext } from '@/hostContext'
import type { AnnotationExportItem, AnnotationExportIcon } from './annotationMarkdown'

const EXPORT_IMAGE_MAX_EDGE = 1280

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

export type ExportImageChoice =
  | { kind: 'thumbnail'; value: string }
  | { kind: 'file'; path: string }
  | { kind: 'dataUrl'; value: string }

/** Prefer the small preview. The full file is only read when no preview exists. */
export const chooseExportImage = (
  mark: Pick<Mark, 'filePath' | 'thumbnail' | 'imageUrl'>,
): ExportImageChoice | undefined => {
  const thumbnail = mark.thumbnail?.trim()
  if (thumbnail) {
    return { kind: 'thumbnail', value: thumbnail }
  }
  const filePath = mark.filePath?.trim()
  if (filePath) {
    return { kind: 'file', path: filePath }
  }
  const imageUrl = mark.imageUrl?.trim()
  if (imageUrl?.startsWith('data:')) {
    return { kind: 'dataUrl', value: imageUrl }
  }
  return undefined
}

const fitExportImage = async (blob: Blob) => {
  if (!hasHostContext()) {
    return blob
  }
  try {
    const worker = getHostContext().globalWorker
    const size = await worker.getImageSize(blob)
    const longest = Math.max(size.width, size.height)
    if (!Number.isFinite(longest) || longest <= EXPORT_IMAGE_MAX_EDGE) {
      return blob
    }
    const scale = EXPORT_IMAGE_MAX_EDGE / longest
    const resized = await worker.resizeImage(
      blob,
      Math.max(1, Math.round(size.width * scale)),
      Math.max(1, Math.round(size.height * scale)),
      { quality: 0.9, mimetype: 'image/jpeg' },
    )
    return resized.size > 0 ? resized : blob
  } catch {
    return blob
  }
}

const dataUrlFromFile = async (filePath: string) => {
  if (!hasHostContext()) {
    return undefined
  }
  const blob = await getHostContext().fileVisitor.readFile(filePath)
  const dataUrl = await blobToDataUrl(await fitExportImage(blob))
  return dataUrl.startsWith('data:') ? dataUrl : undefined
}

const loadMarkImage = async (mark: Pick<Mark, 'filePath' | 'thumbnail' | 'imageUrl'>) => {
  const choice = chooseExportImage(mark)
  if (!choice) {
    return undefined
  }
  if (choice.kind !== 'file') {
    return choice.value
  }
  try {
    const dataUrl = await dataUrlFromFile(choice.path)
    if (dataUrl) {
      return dataUrl
    }
  } catch {
    // A stored data URL can still stand in for the missing file.
  }
  const imageUrl = mark.imageUrl?.trim()
  return imageUrl?.startsWith('data:') ? imageUrl : undefined
}

export const highlightExportIcon = (
  mark: Pick<Mark, 'type' | 'customColor'>,
  defaultColor?: string,
): AnnotationExportIcon | undefined => {
  const color = mark.customColor?.trim() || defaultColor || ''
  if (mark.type === 'bookmark') {
    return { name: 'bookmark', color: color || '#14ae5c' }
  }
  if (mark.type === 'favorite') {
    return { name: 'favorite', color: color || '#ff5722' }
  }
  return undefined
}

export const mapHighlightItem = async (
  mark: Mark,
  defaultColor?: string,
): Promise<AnnotationExportItem> => ({
  id: mark.markId,
  kind: 'highlight',
  text: mark.text ?? '',
  navUrl: mark.navUrl,
  navTitle: mark.navTitle,
  pageNumber: mark.pageNumber,
  progress: mark.progress,
  updatedAt: mark.updatedAt,
  icon: highlightExportIcon(mark, defaultColor),
  imageDataUrl: await loadMarkImage(mark),
  notes: getNotes(mark).map((note) => note.content.trim()).filter(Boolean),
})

export const mapTranslateItem = (mark: TranslateMark): AnnotationExportItem => ({
  id: mark.markId,
  kind: 'translate',
  text: mark.text ?? '',
  navUrl: mark.navUrl,
  navTitle: mark.navTitle,
  pageNumber: mark.pageNumber,
  progress: mark.progress,
  updatedAt: mark.updatedAt,
  sections: (mark.results ?? [])
    .filter((record) => record.translatedText.trim())
    .map((record) => ({
      title: record.language?.nativeTitle || record.language?.title || record.language?.code || '',
      body: record.translatedText.trim(),
    })),
})

export const mapExplainItem = (
  mark: ExplainMark,
  sectionTitle: (detail: string) => string,
): AnnotationExportItem => ({
  id: mark.markId,
  kind: 'explain',
  text: mark.text ?? '',
  navUrl: mark.navUrl,
  navTitle: mark.navTitle,
  pageNumber: mark.pageNumber,
  updatedAt: mark.updatedAt,
  sections: (mark.results ?? [])
    .filter((record) => record.explanation.trim())
    .map((record) => ({
      title: sectionTitle(record.detail),
      body: record.explanation.trim(),
    })),
})

export const mapLookupItem = (
  mark: LookupMark,
  sectionTitle: (detail: string) => string,
): AnnotationExportItem => ({
  id: mark.markId,
  kind: 'lookup',
  text: mark.text ?? '',
  navUrl: mark.navUrl,
  navTitle: mark.navTitle,
  pageNumber: mark.pageNumber,
  updatedAt: mark.updatedAt,
  sections: (mark.results ?? [])
    .filter((record) => record.lookup.trim())
    .map((record) => ({
      title: sectionTitle(record.detail),
      body: record.lookup.trim(),
    })),
})
