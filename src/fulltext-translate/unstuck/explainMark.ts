import { computeUniqueId, getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { DocumentCitation } from '@/ai/chat'
import { clipUnstuckPassage, EXPLAIN_PROMPT_REVISION, type ExplainPassageDetail } from './explainPassage'

export type ExplainRecord = {
  id: string
  detail: ExplainPassageDetail
  explanation: string
  promptRevision?: number
  updatedAt: number
}

export type ExplainMark = {
  markId: string
  simpleId: string
  text: string
  results: ExplainRecord[]
  url?: string
  pageNumber?: number
  fileIndex?: number
  startTextOffset?: number
  endTextOffset?: number
  snippet?: string
  navUrl?: string
  navTitle?: string
  resourceTitle?: string
  createdAt: number
  updatedAt: number
  ownerId?: string
}

export type UpsertExplainRecordInput = {
  detail?: ExplainPassageDetail
  explanation: string
}

export const normalizeExplainDetail = (
  detail: ExplainPassageDetail | undefined,
): ExplainPassageDetail => (detail === 'detailed' ? 'detailed' : 'brief')

export const computeExplainMarkId = (simpleId: string, text: string): string =>
  computeUniqueId(`explain|${simpleId}|${clipUnstuckPassage(text)}`)

export const buildExplainMark = (input: {
  simpleId: string
  text: string
  markId?: string
}): ExplainMark => {
  const now = Date.now()
  const text = clipUnstuckPassage(input.text)
  return {
    markId: input.markId || computeExplainMarkId(input.simpleId, text),
    simpleId: input.simpleId,
    text,
    results: [],
    createdAt: now,
    updatedAt: now,
  }
}

export const applyExplainCitation = (
  mark: ExplainMark,
  citation?: DocumentCitation | null,
  chapterTitle?: string,
) => {
  if (citation?.url) {
    mark.url = citation.url
  }
  if (citation?.pageNumber != null) {
    mark.pageNumber = citation.pageNumber
  }
  if (citation?.fileIndex != null) {
    mark.fileIndex = citation.fileIndex
  }
  if (citation?.startTextOffset != null) {
    mark.startTextOffset = citation.startTextOffset
  }
  if (citation?.endTextOffset != null) {
    mark.endTextOffset = citation.endTextOffset
  }
  if (citation?.snippet?.trim()) {
    mark.snippet = citation.snippet.trim()
  }
  if (citation?.resourceTitle?.trim()) {
    mark.resourceTitle = citation.resourceTitle.trim()
  }
  if (citation?.navUrl?.trim()) {
    mark.navUrl = citation.navUrl.trim()
  }
  const navTitle = citation?.navPointTitle?.trim() || chapterTitle?.trim()
  if (navTitle) {
    mark.navTitle = navTitle
  }
}

export const explainMarkToCitation = (
  mark: ExplainMark,
  simpleId: string,
): DocumentCitation => ({
  id: mark.markId,
  simpleId,
  resourceTitle: mark.resourceTitle ?? '',
  url: mark.url,
  fileIndex: mark.fileIndex,
  pageNumber: mark.pageNumber,
  startTextOffset: mark.startTextOffset,
  endTextOffset: mark.endTextOffset,
  snippet: mark.snippet || mark.text,
  navPointTitle: mark.navTitle,
  navUrl: mark.navUrl,
})

export const upsertExplainRecord = (
  mark: ExplainMark,
  input: UpsertExplainRecordInput,
): ExplainRecord => {
  const now = Date.now()
  const detail = normalizeExplainDetail(input.detail)
  if (!mark.results) {
    mark.results = []
  }
  const existing = mark.results.find((item) => item.detail === detail)
  if (existing) {
    existing.explanation = input.explanation
    existing.promptRevision = EXPLAIN_PROMPT_REVISION
    existing.updatedAt = now
    mark.results = [existing]
    mark.updatedAt = now
    return existing
  }
  const record: ExplainRecord = {
    id: getRandomId(),
    detail,
    explanation: input.explanation,
    promptRevision: EXPLAIN_PROMPT_REVISION,
    updatedAt: now,
  }
  mark.results = [record]
  mark.updatedAt = now
  return record
}

export const removeExplainRecord = (mark: ExplainMark, recordId: string): boolean => {
  if (!recordId || !mark.results?.length) {
    return false
  }
  const next = mark.results.filter((item) => item.id !== recordId)
  if (next.length === mark.results.length) {
    return false
  }
  mark.results = next
  mark.updatedAt = Date.now()
  return true
}

/** Show the current card. Older brief or detailed records stay visible until the next explanation. */
export const visibleExplainRecords = (mark: Pick<ExplainMark, 'results'>): ExplainRecord[] => {
  const filled = (mark.results ?? []).filter((item) => item.explanation.trim())
  const current = filled.filter((item) => item.promptRevision === EXPLAIN_PROMPT_REVISION)
  if (current.length > 0) {
    return current
  }
  const detailed = filled.filter((item) => normalizeExplainDetail(item.detail) === 'detailed')
  if (detailed.length > 0) {
    return detailed
  }
  return filled.filter((item) => normalizeExplainDetail(item.detail) !== 'detailed')
}

export const findExplainRecord = (
  mark: ExplainMark | undefined,
  detail?: ExplainPassageDetail,
): ExplainRecord | undefined =>
  mark?.results?.find(
    (item) =>
      (detail == null || item.detail === normalizeExplainDetail(detail))
      && item.promptRevision === EXPLAIN_PROMPT_REVISION
      && !!item.explanation.trim(),
  )

export const explainMarkMatchesKeyword = (
  mark: Pick<ExplainMark, 'text' | 'results'>,
  keyword: string,
): boolean => {
  const needle = keyword.trim().toLowerCase()
  if (!needle) {
    return true
  }
  if ((mark.text ?? '').toLowerCase().includes(needle)) {
    return true
  }
  return visibleExplainRecords(mark).some((item) => item.explanation.toLowerCase().includes(needle))
}
