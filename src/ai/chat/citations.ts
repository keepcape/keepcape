import type { DocumentCitation, LlmChat } from './types'

/** `[n]`, `[n-n]`, or comma lists like `[445,401,494,542]`. */
export const CITATION_REF_PATTERN = /\[(\d+(?:\s*[-–—－‑,，]\s*\d+)*)\]/g
export const CITE_HREF_PREFIX = 'cite:'

const LINKIFY_CITATION_REF_PATTERN = /\[(\d+(?:\s*[-–—－‑,，]\s*\d+)*)\](?!\()/g

const idsFromCitationMatch = (inner: string | undefined) => {
  if (!inner) {
    return []
  }
  return inner.split(/\s*[-–—－‑,，]\s*/).filter(Boolean)
}

const toCiteMarkdown = (id: string, displayById: Map<string, string>) => {
  let display = displayById.get(id)
  if (!display) {
    display = String(displayById.size + 1)
    displayById.set(id, display)
  }
  return `[${display}](${CITE_HREF_PREFIX}${id})`
}

/**
 * Rewrite `[id]`, `[id-id]`, and `[id,id,...]` into markdown links. Visible numbers
 * restart at 1 in this string; the href keeps the original id for lookup.
 */
export const linkifyCitationRefs = (content: string): string => {
  if (!content) {
    return ''
  }
  const displayById = new Map<string, string>()
  return content.replace(LINKIFY_CITATION_REF_PATTERN, (_match, inner: string) =>
    idsFromCitationMatch(inner)
      .map((id) => toCiteMarkdown(id, displayById))
      .join(''),
  )
}

export const parseCiteHref = (href: string | null | undefined): string | undefined => {
  if (!href) {
    return undefined
  }
  try {
    const decoded = decodeURIComponent(href)
    if (!decoded.startsWith(CITE_HREF_PREFIX)) {
      return undefined
    }
    const id = decoded.slice(CITE_HREF_PREFIX.length)
    return id || undefined
  } catch {
    return undefined
  }
}

export const collectChatSimpleIds = (chat: Pick<LlmChat, 'scope'>): string[] => {
  const ids = new Set<string>()
  for (const id of chat.scope?.simpleIds ?? []) {
    if (id) {
      ids.add(id)
    }
  }
  return [...ids]
}

export const createSelectionCitation = (input: {
  simpleId: string
  resourceTitle?: string
  url?: string
  navPointTitle?: string
  navUrl?: string
  selectedText?: string
  startTextOffset?: number
  endTextOffset?: number
  pageNumber?: number
  fileIndex?: number
}): DocumentCitation | undefined => {
  const snippet = input.selectedText?.trim()
  if (!snippet || !input.simpleId) {
    return undefined
  }
  return {
    id: '1',
    simpleId: input.simpleId,
    resourceTitle: input.resourceTitle ?? '',
    url: input.url,
    pageNumber: input.pageNumber,
    fileIndex: input.fileIndex,
    startTextOffset: input.startTextOffset,
    endTextOffset: input.endTextOffset,
    snippet,
    navPointTitle: input.navPointTitle,
    navUrl: input.navUrl?.trim() || undefined,
  }
}

/** A book image location. Unlike a text selection, it does not need a snippet. */
export const createImageCitation = (input: {
  simpleId: string
  resourceTitle?: string
  url?: string
  pageNumber?: number
  tagName?: string
  tagIndex?: number
  pdfDest?: string
  navPointTitle?: string
  navUrl?: string
}): DocumentCitation | undefined => {
  if (!input.simpleId) {
    return undefined
  }
  const url = input.url?.trim() || undefined
  const tagName = input.tagName?.trim() || undefined
  const pdfDest = input.pdfDest?.trim() || undefined
  const pageNumber = input.pageNumber && input.pageNumber > 0 ? input.pageNumber : undefined
  if (!url && !tagName && !pdfDest && !pageNumber) {
    return undefined
  }
  return {
    id: '1',
    simpleId: input.simpleId,
    resourceTitle: input.resourceTitle ?? '',
    url,
    pageNumber,
    tagName,
    tagIndex: input.tagIndex,
    pdfDest,
    navPointTitle: input.navPointTitle,
    navUrl: input.navUrl?.trim() || undefined,
  }
}

export const isImageCitation = (
  citation: Pick<DocumentCitation, 'snippet' | 'tagName' | 'pdfDest' | 'pageNumber' | 'url'> | undefined,
) => {
  if (!citation || citation.snippet?.trim()) {
    return false
  }
  return !!(citation.tagName || citation.pdfDest || (citation.pageNumber && citation.pageNumber > 0) || citation.url)
}

export const formatCitationContext = (citations: DocumentCitation[]): string => {
  return citations
    .map((item) => {
      const heading = [item.resourceTitle, item.navPointTitle].filter(Boolean).join(' / ')
      const snippet = item.snippet?.trim() ?? ''
      return `[${item.id}] ${heading}${snippet ? ` · ${snippet}` : ''}`
    })
    .filter((line) => line.trim())
    .join('\n\n')
}

export const parseCitedIds = (content: string): string[] => {
  if (!content) {
    return []
  }
  const ids = new Set<string>()
  for (const match of content.matchAll(CITATION_REF_PATTERN)) {
    for (const id of idsFromCitationMatch(match[1])) {
      ids.add(id)
    }
  }
  return [...ids]
}

export const resolveMessageCitations = (
  content: string,
  available: DocumentCitation[],
): DocumentCitation[] => {
  if (available.length === 0) {
    return []
  }
  const cited = new Set(parseCitedIds(content))
  if (cited.size === 0) {
    return []
  }
  return available.filter((item) => cited.has(item.id))
}

export const stripUnmatchedCitationRefs = (
  content: string,
  available: DocumentCitation[],
): string => {
  if (!content) {
    return ''
  }
  const allowed = new Set(available.map((item) => item.id))
  return content.replace(CITATION_REF_PATTERN, (match, inner: string) => {
    const ids = idsFromCitationMatch(inner)
    return ids.length > 0 && ids.every((id) => allowed.has(id)) ? match : ''
  })
}

export const collectCitedResourceIds = (citations: DocumentCitation[] | undefined): string[] => {
  const ids = new Set<string>()
  for (const item of citations ?? []) {
    if (item.simpleId) {
      ids.add(item.simpleId)
    }
  }
  return [...ids]
}

export type ChatTextPart =
  | { type: 'text'; text: string }
  | { type: 'cite'; id: string }

export const splitCitationText = (content: string): ChatTextPart[] => {
  if (!content) {
    return []
  }
  const parts: ChatTextPart[] = []
  let lastIndex = 0
  for (const match of content.matchAll(CITATION_REF_PATTERN)) {
    const index = match.index ?? 0
    if (index > lastIndex) {
      parts.push({ type: 'text', text: content.slice(lastIndex, index) })
    }
    for (const id of idsFromCitationMatch(match[1])) {
      parts.push({ type: 'cite', id })
    }
    lastIndex = index + match[0].length
  }
  if (lastIndex < content.length) {
    parts.push({ type: 'text', text: content.slice(lastIndex) })
  }
  return parts
}
