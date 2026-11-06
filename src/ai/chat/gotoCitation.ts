import { ReaderHub } from '@foxycape/core/ReaderHub'
import { FileLocation, type Reader } from '@foxycape/core/kernal'
import type { ResourceTabPayload } from '@/tabs/types'
import { readerBookIds, readerMatchesBookId, tabBookIds } from '../bookIdentity'
import type { DocumentCitation } from './types'
import { getSimpleId } from '@/mediaTypes/relatedId'

export type CitationGoto = (
  reader: Reader,
  citation: DocumentCitation,
  url?: string,
) => Promise<boolean>

export type CitationGotoHandler = {
  supports: (reader: Reader) => boolean
  goto: CitationGoto
}

const citationGotos: CitationGotoHandler[] = []

export const registerCitationGoto = (handler: CitationGotoHandler): void => {
  if (!citationGotos.includes(handler)) {
    citationGotos.push(handler)
  }
}

type WorkspaceTabLocator = {
  columns: Array<{ id: string; tabIds: string[] }>
  tabs: Record<string, { payload?: ResourceTabPayload } | undefined>
  setActiveTab: (columnId: string, tabId: string) => void
}

export const getReaderRelatedId = (reader: Reader | null | undefined): string =>
  reader ? getSimpleId(reader) : ''

export const findOpenedReader = (simpleId: string): Reader | undefined => {
  const id = simpleId.trim()
  if (!id) {
    return undefined
  }
  return ReaderHub.readers.find((reader) => readerMatchesBookId(reader, id))
}

const tabMatchesBook = (
  tab: { payload?: ResourceTabPayload } | undefined,
  simpleId: string,
) => {
  if (!tab) {
    return false
  }
  if (tabBookIds(tab).includes(simpleId)) {
    return true
  }
  const reader = findOpenedReader(simpleId)
  const readerIds = readerBookIds(reader)
  return readerIds.length > 0 && tabBookIds(tab).some((id) => readerIds.includes(id))
}

export const activateWorkspaceTabForResource = (
  workspace: WorkspaceTabLocator,
  simpleId: string,
): boolean => {
  const id = simpleId.trim()
  if (!id) {
    return false
  }
  for (const column of workspace.columns) {
    for (const tabId of column.tabIds) {
      const tab = workspace.tabs[tabId]
      if (tabMatchesBook(tab, id)) {
        workspace.setActiveTab(column.id, tabId)
        return true
      }
    }
  }
  return false
}

const resolveCitationUrl = async (reader: Reader, citation: DocumentCitation) => {
  if (citation.url) {
    return citation.url
  }
  if (citation.fileIndex == null) {
    return undefined
  }
  const documents = await reader.getFileParser()?.getTextDocuments()
  return documents?.[citation.fileIndex]?.url
}

export const gotoDocumentCitation = async (
  citation: DocumentCitation,
  workspace?: WorkspaceTabLocator,
): Promise<'jumped' | 'other-document' | 'no-reader'> => {
  const reader =
    findOpenedReader(citation.simpleId) ??
    (!citation.simpleId ? (ReaderHub.getFocusReader() ?? ReaderHub.getActiveReader() ?? undefined) : undefined)
  if (!reader) {
    return citation.simpleId ? 'other-document' : 'no-reader'
  }
  if (workspace && citation.simpleId) {
    activateWorkspaceTabForResource(workspace, citation.simpleId)
  }
  const url = await resolveCitationUrl(reader, citation)
  for (const handler of citationGotos) {
    if (!handler.supports(reader)) {
      continue
    }
    if (await handler.goto(reader, citation, url)) {
      return 'jumped'
    }
  }
  if (url) {
    const location = new FileLocation(url, 1, 'symbol')
    location.symbolType = 'char'
    location.current = citation.startTextOffset ?? 0
    location.text = citation.snippet
    location.from = 'search'
    location.storeCurrent = true
    location.scrollIntoViewIfNeeded = true
    await reader.goto(location)
  }
  return 'jumped'
}
