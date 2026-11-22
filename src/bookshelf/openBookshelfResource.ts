import type { OpenTabInput, TabContent } from '@/tabs'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useWorkspaceStore } from '@/stores'
import { hasRemoteOpenIdentity, openRemoteFrom } from '@/reader/openSource'
import type { Resource } from './types'
import { metadataFromResource } from './resourceListMeta'
import { ensureFilePermission, isFileSystemFileHandle, isLocalFilePath } from './fileHandle'
import { hasOfficialCloudFile } from './syncStatus'

const nativeSourceExists = async (handle: string) => {
  if (!hasHostContext()) {
    return false
  }
  return getHostContext().fileVisitor.exists(handle)
}

export const resolveBookshelfSource = async (resource: Resource) => {
  if (resource.handle == null) {
    return undefined
  }
  if (typeof resource.handle === 'string' && isLocalFilePath(resource.handle)) {
    if (!(await nativeSourceExists(resource.handle))) {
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

export type OpenBookshelfResourceOptions = {
  /** When false, do not ask the user to grant file access. */
  requestPermission?: boolean
}

export const openBookshelfResource = async (
  resource: Resource,
  options?: OpenBookshelfResourceOptions,
) => {
  if (isFileSystemFileHandle(resource.handle)) {
    const allowed = await ensureFilePermission(resource.handle, {
      request: options?.requestPermission !== false,
    })
    if (!allowed) {
      return { ok: false as const, reason: 'permission' as const, resource }
    }
  }
  const source = await resolveBookshelfSource(resource)
  const canRemote = hasOfficialCloudFile(resource)
  if (source == null && !canRemote) {
    if (resource.handle == null) {
      return { ok: false as const, reason: 'missing' as const }
    }
    return {
      ok: false as const,
      reason: isLocalFilePath(resource.handle) ? ('unreadable' as const) : ('missing' as const),
    }
  }
  const metadata = metadataFromResource(resource)
  applyTab({
    type: 'resource',
    title: metadata?.title || resource.fileName,
    url: source,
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

export const resolveWorkspaceSource = async (source: unknown) => {
  if (isLocalFilePath(source) && !(await nativeSourceExists(source))) {
    return undefined
  }
  return source
}

export const openWorkspaceSource = async (
  source: unknown,
  title?: string,
  extra?: { fileName?: string; extension?: string },
) => {
  const resolved = await resolveWorkspaceSource(source)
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
