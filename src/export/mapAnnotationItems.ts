import type { Mark } from '@/mark/Mark'
import { getNotes } from '@/mark/Mark'
import type { TranslateMark } from '@/services/translator'
import type { ExplainMark } from '@/fulltext-translate/unstuck/explainMark'
import type { LookupMark } from '@/fulltext-translate/unstuck/lookupMark'
import { getHostContext, hasHostContext } from '@/hostContext'
import type { AnnotationExportItem, AnnotationExportIcon } from './annotationMarkdown'

const blobToDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })

const loadMarkImage = async (mark: Pick<Mark, 'filePath' | 'thumbnail' | 'imageUrl'>) => {
  const filePath = mark.filePath?.trim()
  if (filePath && hasHostContext()) {
    try {
      const blob = await getHostContext().fileVisitor.readFile(filePath)
      const dataUrl = await blobToDataUrl(blob)
      if (dataUrl.startsWith('data:')) {
        return dataUrl
      }
    } catch {
      // The thumbnail is still a usable preview.
    }
  }
  const thumbnail = mark.thumbnail?.trim()
  if (thumbnail) {
    return thumbnail
  }
  const imageUrl = mark.imageUrl?.trim()
  if (imageUrl?.startsWith('data:')) {
    return imageUrl
  }
  return undefined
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
