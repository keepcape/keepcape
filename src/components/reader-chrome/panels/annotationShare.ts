import { visibleExplainRecords, type ExplainMark } from '@/fulltext-translate/unstuck/explainMark'
import { visibleLookupRecords, type LookupMark } from '@/fulltext-translate/unstuck/lookupMark'
import { getNotes, type Mark } from '@/services/mark/Mark'
import type { ShareImageSource } from '@/services/share/card/resolveShareImage'
import type { ShareResultKind } from '@/services/share/card/types'
import type { TranslateMark } from '@/services/translator'

export type AnnotationShareRequest = {
  sourceText: string
  resultKind: ShareResultKind | null
  resultText: string
  comment?: string
  image?: ShareImageSource
}

const shareImage = (
  mark: Pick<Mark, 'filePath' | 'thumbnail' | 'imageUrl'>,
): ShareImageSource | undefined => {
  const filePath = mark.filePath?.trim() || undefined
  const thumbnail = mark.thumbnail?.trim() || undefined
  const imageUrl = mark.imageUrl?.trim() || undefined
  if (!filePath && !thumbnail && !imageUrl) {
    return undefined
  }
  return { filePath, thumbnail, imageUrl }
}

const joinParts = (parts: readonly string[]) =>
  parts
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .join('\n\n')

export const highlightShareRequest = (
  mark: Pick<Mark, 'text' | 'notes' | 'filePath' | 'thumbnail' | 'imageUrl'>,
): AnnotationShareRequest => ({
  sourceText: mark.text.trim(),
  resultKind: null,
  resultText: '',
  comment: getNotes(mark)[0]?.content.trim() ?? '',
  image: shareImage(mark),
})

export const translateShareRequest = (
  mark: Pick<TranslateMark, 'text' | 'results'>,
): AnnotationShareRequest => ({
  sourceText: mark.text.trim(),
  resultKind: 'translate',
  resultText: joinParts((mark.results ?? []).map((record) => record.translatedText)),
})

export const explainShareRequest = (
  mark: Pick<ExplainMark, 'text' | 'results'>,
): AnnotationShareRequest => ({
  sourceText: mark.text.trim(),
  resultKind: 'explain',
  resultText: joinParts(visibleExplainRecords(mark).map((record) => record.explanation)),
})

export const lookupShareRequest = (
  mark: Pick<LookupMark, 'text' | 'results'>,
): AnnotationShareRequest => ({
  sourceText: mark.text.trim(),
  resultKind: 'lookup',
  resultText: joinParts(visibleLookupRecords(mark).map((record) => record.lookup)),
})
