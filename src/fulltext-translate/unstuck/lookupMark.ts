import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { DocumentCitation } from '@/ai/chat'
import { clipUnstuckPassage } from './explainPassage'
import { LOOKUP_PROMPT_REVISION, type LookupWordDetail } from './lookupWord'

export type LookupRecord = {
  id: string
  detail: LookupWordDetail
  lookup: string
  promptRevision?: number
  updatedAt: number
}

export type LookupMark = {
  markId: string
  simpleId: string
  text: string
  results: LookupRecord[]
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

export type UpsertLookupRecordInput = {
  detail: LookupWordDetail
  lookup: string
}

export const normalizeLookupDetail = (
  detail: LookupWordDetail | undefined,
): LookupWordDetail => (detail === 'detailed' ? 'detailed' : 'brief')

export const buildLookupMark = (input: {
  simpleId: string
  text: string
  markId: string
}): LookupMark => {
  const now = Date.now()
  return {
    markId: input.markId,
    simpleId: input.simpleId,
    text: clipUnstuckPassage(input.text),
    results: [],
    createdAt: now,
    updatedAt: now,
  }
}

export const applyLookupCitation = (
  mark: LookupMark,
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

export const lookupMarkToCitation = (
  mark: LookupMark,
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

export const upsertLookupRecord = (
  mark: LookupMark,
  input: UpsertLookupRecordInput,
): LookupRecord => {
  const now = Date.now()
  const detail = normalizeLookupDetail(input.detail)
  if (!mark.results) {
    mark.results = []
  }
  const existing = mark.results.find((item) => item.detail === detail)
  if (existing) {
    existing.lookup = input.lookup
    existing.promptRevision = LOOKUP_PROMPT_REVISION
    existing.updatedAt = now
    mark.results = [existing]
    mark.updatedAt = now
    return existing
  }
  const record: LookupRecord = {
    id: getRandomId(),
    detail,
    lookup: input.lookup,
    promptRevision: LOOKUP_PROMPT_REVISION,
    updatedAt: now,
  }
  mark.results = [record]
  mark.updatedAt = now
  return record
}

export const removeLookupRecord = (mark: LookupMark, recordId: string): boolean => {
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

/** Show the current card. Older brief or detailed records stay visible until the next lookup. */
export const visibleLookupRecords = (mark: Pick<LookupMark, 'results'>): LookupRecord[] => {
  const filled = (mark.results ?? []).filter((item) => item.lookup.trim())
  const current = filled.filter((item) => item.promptRevision === LOOKUP_PROMPT_REVISION)
  if (current.length > 0) {
    return current
  }
  const detailed = filled.filter((item) => normalizeLookupDetail(item.detail) === 'detailed')
  if (detailed.length > 0) {
    return detailed
  }
  return filled.filter((item) => normalizeLookupDetail(item.detail) !== 'detailed')
}

export const findLookupRecord = (
  mark: LookupMark | undefined,
  detail?: LookupWordDetail,
): LookupRecord | undefined =>
  mark?.results?.find(
    (item) =>
      (detail == null || item.detail === normalizeLookupDetail(detail))
      && item.promptRevision === LOOKUP_PROMPT_REVISION
      && !!item.lookup.trim(),
  )

export const lookupMarkMatchesKeyword = (
  mark: Pick<LookupMark, 'text' | 'results'>,
  keyword: string,
): boolean => {
  const needle = keyword.trim().toLowerCase()
  if (!needle) {
    return true
  }
  if ((mark.text ?? '').toLowerCase().includes(needle)) {
    return true
  }
  return visibleLookupRecords(mark).some((item) => item.lookup.toLowerCase().includes(needle))
}
