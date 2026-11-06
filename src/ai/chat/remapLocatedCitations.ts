import type { DocumentCitation, ResourceRef } from './types'
import { parseTextLocations } from '@/services/texts/textLocation'

export type RemapLocatedCitationsResult = {
  text: string
  citations: DocumentCitation[]
  nextId: number
}

const trimSnippet = (value: string) => value.replace(/\s+/g, ' ').trim()

/**
 * Replace inline `[f{file}-{start}-{end}]` markers with sequential `[n]` refs
 * and build a local mapping the chat model never sees.
 */
export const remapLocatedCitations = (
  raw: string,
  resource: Pick<ResourceRef, 'simpleId' | 'title'> & { cover?: string },
  startId = 1,
): RemapLocatedCitationsResult => {
  const locations = parseTextLocations(raw)
  if (locations.length === 0) {
    const snippet = trimSnippet(raw)
    if (!snippet) {
      return { text: raw, citations: [], nextId: startId }
    }
    return { text: raw, citations: [], nextId: startId }
  }

  const citations: DocumentCitation[] = []
  const parts: string[] = []
  let cursor = 0
  let nextId = startId

  for (const location of locations) {
    const snippet = trimSnippet(raw.slice(cursor, location.index))
    const id = String(nextId)
    nextId += 1
    if (snippet) {
      parts.push(`${snippet}[${id}]`)
    } else {
      parts.push(`[${id}]`)
    }
    citations.push({
      id,
      simpleId: resource.simpleId,
      resourceTitle: resource.title || resource.simpleId,
      fileIndex: location.fileIndex,
      startTextOffset: location.startOffset,
      endTextOffset: location.endOffset,
      snippet,
    })
    cursor = location.index + location.length
  }

  const tail = raw.slice(cursor)
  if (tail.trim()) {
    parts.push(tail)
  }

  return {
    text: parts.join('\n').replace(/\n{3,}/g, '\n\n').trim(),
    citations,
    nextId,
  }
}

export const createCitationCollector = () => {
  let nextId = 1
  const citations: DocumentCitation[] = []

  const append = (
    raw: string,
    resource: Pick<ResourceRef, 'simpleId' | 'title'>,
    heading?: string,
  ) => {
    const remapped = remapLocatedCitations(raw, resource, nextId)
    nextId = remapped.nextId
    citations.push(...remapped.citations)
    const body = remapped.text.trim()
    if (!body) {
      return ''
    }
    return heading ? `${heading}\n${body}` : body
  }

  return {
    append,
    getCitations: () => [...citations],
  }
}
