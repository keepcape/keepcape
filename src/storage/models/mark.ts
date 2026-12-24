import type { ContentRange } from '@foxycape/core/kernal/ContentRange'

/** Mark category */
export type MarkType = 'drawline' | 'note' | 'bookmark' | 'favorite' | (string & {})

/** Drawline visual style */
export type MarkStyleName = 'mark_pen' | 'wavy_line' | 'underline_straight' | (string & {})

/** User-authored note attached to a mark. */
export type Note = {
  id: string
  content: string
  createdAt: number
  updatedAt: number
}

/**
 * Persisted annotation mark.
 * Position is expressed by {@link contentRange} (reflowable / fixed / media).
 */
export type Mark = {
  markId: string
  simpleId: string
  type: MarkType
  text: string
  styleName: MarkStyleName
  customColor?: string
  /** Position source for restore / hit-test; format depends on media type */
  contentRange: ContentRange
  /**
   * Source-text range when {@link contentRange} is on a translation `<mt>`.
   * Used to restore / goto after full-text translation is turned off.
   */
  fallbackContentRange?: ContentRange
  /** Convenience page for fixed-layout marks; omit for reflowable / media */
  pageNumber?: number
  /** Convenience spine/document URL for reflowable marks; omit for fixed / media */
  url?: string
  /** The image url in chapter document(e.g. SVG image url or HTML image url) or full image url(eg. data:image/jpeg;base64,... or https://...) */
  imageUrl?: string
  /** 150x150 JPEG data URL for list / personal-center preview */
  thumbnail?: string
  /** OPFS path of the persisted full-size collected image */
  filePath?: string
  /** Document-wide progress (0~1) computed from the mark's content range */
  progress?: number
  /** Chapter / TOC entry URL */
  navUrl?: string
  /** Chapter / TOC entry title */
  navTitle?: string
  /** PDF in-document destination, typically `[{"num":3,"gen":0},{"name":"XYZ"},68,440,0]` */
  pdfDest?: string
  /** User-authored notes attached to this mark */
  notes?: Note[]
  createdAt: number
  updatedAt: number
}

export const getNotes = (mark: Pick<Mark, 'notes'>): Note[] => mark.notes ?? []

export const markMatchesKeyword = (
  mark: Pick<Mark, 'text' | 'notes'>,
  keyword: string,
): boolean => {
  const needle = keyword.trim().toLowerCase()
  if (!needle) {
    return true
  }
  if ((mark.text ?? '').toLowerCase().includes(needle)) {
    return true
  }
  return getNotes(mark).some((note) => note.content.toLowerCase().includes(needle))
}
