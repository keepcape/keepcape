import type { OpenTabInput, TabContent } from '@/tabs'
import { useWorkspaceStore } from '@/stores'
import { hasRemoteOpenIdentity, openRemoteFrom } from '@/reader/openSource'
import type { Resource } from './types'
import { metadataFromResource } from './resourceListMeta'
import { isLocalFilePath, type IFileVisitor } from '@/fileVisitor'

export type BookshelfSourceVisitor = Pick<IFileVisitor, 'exists'>

const nativeSourceExists = async (handle: string, fileVisitor?: BookshelfSourceVisitor) => {
  if (!fileVisitor) {
    return false
  }
  return fileVisitor.exists(handle)
}

export const resolveBookshelfSource = async (
  resource: Resource,
  fileVisitor?: BookshelfSourceVisitor,
) => {
  if (resource.handle == null) {
    return undefined
  }
  if (typeof resource.handle === 'string' && isLocalFilePath(resource.handle)) {
    if (!(await nativeSourceExists(resource.handle, fileVisitor))) {
      return undefined
    }
  }
  return resource.handle
}

const findTabByBookshelfId = (bookshelfId: number) => {
  const workspace = useWorkspaceStore()
  for (const column of workspace.columns) {
    const tabId = column.tabIds.find((id) => workspace.tabs[id]?.payload?.bookshelfId === bookshelfId)
    if (tabId) {
      return { columnId: column.id, tabId }
    }
  }
  return null
}

/** Align with ReaderPane emptiness: no local source and no remote/bookshelf identity. */
const isEmptyTab = (tab?: TabContent) => {
  if (!tab || tab.url != null) {
    return false
  }
  if (hasRemoteOpenIdentity(tab.payload)) {
    return false
  }
  if (typeof tab.payload?.bookshelfId === 'number') {
    return false
  }
  return true
}

const findEmptyTab = () => {
  const workspace = useWorkspaceStore()
  const column = workspace.activeColumn
  if (!column) {
    return null
  }
  if (column.activeTabId && isEmptyTab(workspace.tabs[column.activeTabId])) {
    return { columnId: column.id, tabId: column.activeTabId }
  }
  const tabId = column.tabIds.find((id) => isEmptyTab(workspace.tabs[id]))
  return tabId ? { columnId: column.id, tabId } : null
}

const applyTab = (input: OpenTabInput) => {
  const workspace = useWorkspaceStore()
  const bookshelfId = input.payload?.bookshelfId
  if (typeof bookshelfId === 'number') {
    const existing = findTabByBookshelfId(bookshelfId)
    if (existing) {
      workspace.setActiveTab(existing.columnId, existing.tabId)
      workspace.showWorkspace()
      return existing.tabId
    }
  }
  const empty = findEmptyTab()
  if (empty) {
    workspace.updateTab(empty.tabId, input)
    workspace.setActiveTab(empty.columnId, empty.tabId)
    workspace.showWorkspace()
    return empty.tabId
  }
  const columnId = workspace.activeColumnId ?? workspace.columns[0]?.id
  if (!columnId) {
    return null
  }
  const tabId = workspace.addTab(columnId, input)
  workspace.showWorkspace()
  return tabId
}

const openFileMetaFrom = (resource: Resource) => ({
  ...(resource.fileName ? { fileName: resource.fileName } : {}),
  ...(resource.extension ? { extension: resource.extension } : {}),
  ...(typeof resource.size === 'number' && Number.isFinite(resource.size) && resource.size > 0
    ? { fileSize: resource.size }
    : {}),
})

export const openBookshelfResource = async (resource: Resource) => {
  const metadata = metadataFromResource(resource)
  applyTab({
    type: 'resource',
    title: metadata?.title || resource.fileName,
    url: resource.handle ?? undefined,
    payload: {
      bookshelfId: resource.id,
      ...openFileMetaFrom(resource),
      ...(resource.simpleId ? { simpleId: resource.simpleId } : {}),
      ...openRemoteFrom(resource),
      ...(metadata ? { metadata } : {}),
    },
  })
  return { ok: true as const }
}

export const resolveWorkspaceSource = async (
  source: unknown,
  fileVisitor?: BookshelfSourceVisitor,
) => {
  if (isLocalFilePath(source) && !(await nativeSourceExists(source, fileVisitor))) {
    return undefined
  }
  return source
}

export const openWorkspaceSource = async (
  source: unknown,
  title?: string,
  extra?: { fileName?: string; extension?: string },
  fileVisitor?: BookshelfSourceVisitor,
) => {
  const resolved = await resolveWorkspaceSource(source, fileVisitor)
  if (resolved == null) {
    return
  }
  applyTab({
    type: 'resource',
    title,
    url: resolved,
    payload: {
      ...(extra?.fileName ? { fileName: extra.fileName } : {}),
      ...(extra?.extension ? { extension: extra.extension } : {}),
    },
  })
}
