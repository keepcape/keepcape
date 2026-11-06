import {
  ALL_FOLDER_ID,
  UNCATEGORIZED_FOLDER_ID,
  type BookshelfFolder,
  type BookshelfItem,
} from './types'

export const FOLDER_DEFAULT_EXPAND_DEPTH = 2

export type FolderDropPosition = 'before' | 'after' | 'inside'

export type FolderTreeNode = {
  id: string
  name: string
  count: number
  depth: number
  isVirtual: boolean
  children: FolderTreeNode[]
}

export type FolderOption = {
  id: string
  name: string
  depth: number
}

const compareFolders = (left: BookshelfFolder, right: BookshelfFolder) => {
  if (left.sortOrder !== right.sortOrder) {
    return left.sortOrder - right.sortOrder
  }
  return left.name.localeCompare(right.name)
}

const childrenOf = (folders: readonly BookshelfFolder[], parentId: string | null) =>
  folders.filter((folder) => (folder.parentId ?? null) === parentId).sort(compareFolders)

export const resourceFolderKey = (resource: BookshelfItem) =>
  resource.folderId || UNCATEGORIZED_FOLDER_ID

export const collectDescendantIds = (
  folders: readonly BookshelfFolder[],
  folderId: string,
): Set<string> => {
  const childrenByParent = new Map<string, string[]>()
  for (const folder of folders) {
    const parent = folder.parentId ?? ''
    const list = childrenByParent.get(parent) ?? []
    list.push(folder.id)
    childrenByParent.set(parent, list)
  }
  const result = new Set<string>()
  const walk = (id: string) => {
    for (const childId of childrenByParent.get(id) ?? []) {
      result.add(childId)
      walk(childId)
    }
  }
  walk(folderId)
  return result
}

export const matchesSelectedFolder = (
  resource: BookshelfItem,
  selectedFolderId: string,
  descendantIds: ReadonlySet<string>,
) => {
  if (selectedFolderId === ALL_FOLDER_ID) {
    return true
  }
  const key = resourceFolderKey(resource)
  if (selectedFolderId === UNCATEGORIZED_FOLDER_ID) {
    return key === UNCATEGORIZED_FOLDER_ID
  }
  return key === selectedFolderId || descendantIds.has(key)
}

export const countMatchingBooksByFolder = (resources: readonly BookshelfItem[]) => {
  const counts = new Map<string, number>()
  for (const resource of resources) {
    const key = resourceFolderKey(resource)
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  return counts
}

export const buildFolderTree = (
  folders: readonly BookshelfFolder[],
  matchCountsByFolderId: ReadonlyMap<string, number>,
  pruneEmpty = true,
): FolderTreeNode[] => {
  const subtreeCount = (folderId: string): number => {
    const own = matchCountsByFolderId.get(folderId) ?? 0
    return own + childrenOf(folders, folderId).reduce((sum, child) => sum + subtreeCount(child.id), 0)
  }

  const buildUserNode = (folder: BookshelfFolder, depth: number): FolderTreeNode | null => {
    const children = childrenOf(folders, folder.id)
      .map((child) => buildUserNode(child, depth + 1))
      .filter((node): node is FolderTreeNode => node != null)
    const count = subtreeCount(folder.id)
    if (pruneEmpty && count === 0 && children.length === 0) {
      return null
    }
    return {
      id: folder.id,
      name: folder.name,
      count,
      depth,
      isVirtual: false,
      children,
    }
  }

  const uncategorizedCount = matchCountsByFolderId.get(UNCATEGORIZED_FOLDER_ID) ?? 0
  const userRoots = childrenOf(folders, null)
    .map((folder) => buildUserNode(folder, 0))
    .filter((node): node is FolderTreeNode => node != null)

  if (uncategorizedCount === 0) {
    return userRoots
  }

  return [
    {
      id: UNCATEGORIZED_FOLDER_ID,
      name: '',
      count: uncategorizedCount,
      depth: 0,
      isVirtual: true,
      children: [],
    },
    ...userRoots,
  ]
}

export const defaultExpandedFolderIds = (
  folders: readonly BookshelfFolder[],
  maxDepth = FOLDER_DEFAULT_EXPAND_DEPTH,
) => {
  const depthById = new Map<string, number>()
  const resolveDepth = (folder: BookshelfFolder): number => {
    const cached = depthById.get(folder.id)
    if (cached != null) {
      return cached
    }
    if (!folder.parentId) {
      depthById.set(folder.id, 0)
      return 0
    }
    const parent = folders.find((item) => item.id === folder.parentId)
    const depth = parent ? resolveDepth(parent) + 1 : 0
    depthById.set(folder.id, depth)
    return depth
  }
  return folders.filter((folder) => resolveDepth(folder) < maxDepth).map((folder) => folder.id)
}

export const flattenFolderOptions = (
  folders: readonly BookshelfFolder[],
  parentId: string | null = null,
  depth = 0,
): FolderOption[] =>
  childrenOf(folders, parentId).flatMap((folder) => [
    { id: folder.id, name: folder.name, depth },
    ...flattenFolderOptions(folders, folder.id, depth + 1),
  ])

export const nextFolderSortOrder = (
  folders: readonly BookshelfFolder[],
  parentId: string | null,
) => {
  const siblings = childrenOf(folders, parentId)
  if (siblings.length === 0) {
    return 0
  }
  return Math.max(...siblings.map((folder) => folder.sortOrder)) + 1
}

export const canDropFolder = (
  folders: readonly BookshelfFolder[],
  sourceId: string,
  targetId: string,
  position: FolderDropPosition,
) => {
  if (!sourceId || sourceId === targetId) {
    return false
  }
  if (sourceId === ALL_FOLDER_ID || sourceId === UNCATEGORIZED_FOLDER_ID) {
    return false
  }
  const source = folders.find((folder) => folder.id === sourceId)
  if (!source) {
    return false
  }
  if (targetId === ALL_FOLDER_ID || targetId === UNCATEGORIZED_FOLDER_ID) {
    return position !== 'before'
  }
  const target = folders.find((folder) => folder.id === targetId)
  if (!target) {
    return false
  }
  return !collectDescendantIds(folders, sourceId).has(targetId)
}

export const planFolderMove = (
  folders: readonly BookshelfFolder[],
  sourceId: string,
  targetId: string,
  position: FolderDropPosition,
): BookshelfFolder[] => {
  if (!canDropFolder(folders, sourceId, targetId, position)) {
    return []
  }
  const source = folders.find((folder) => folder.id === sourceId)
  if (!source) {
    return []
  }

  let nextParentId: string | null
  let insertIndex: number
  if (targetId === ALL_FOLDER_ID || targetId === UNCATEGORIZED_FOLDER_ID) {
    nextParentId = null
    const roots = childrenOf(folders, null).filter((folder) => folder.id !== sourceId)
    insertIndex = position === 'after' ? 0 : roots.length
  } else {
    const target = folders.find((folder) => folder.id === targetId)
    if (!target) {
      return []
    }
    if (position === 'inside') {
      nextParentId = target.id
      insertIndex = childrenOf(folders, target.id).filter((folder) => folder.id !== sourceId).length
    } else {
      nextParentId = target.parentId ?? null
      const siblings = childrenOf(folders, nextParentId).filter((folder) => folder.id !== sourceId)
      const targetIndex = siblings.findIndex((folder) => folder.id === targetId)
      if (targetIndex < 0) {
        return []
      }
      insertIndex = position === 'before' ? targetIndex : targetIndex + 1
    }
  }

  const oldParentId = source.parentId ?? null
  const moved: BookshelfFolder = { ...source, parentId: nextParentId }
  const nextSiblings = childrenOf(folders, nextParentId).filter((folder) => folder.id !== sourceId)
  nextSiblings.splice(insertIndex, 0, moved)

  const now = Date.now()
  const originals = new Map(folders.map((folder) => [folder.id, folder]))
  const changed: BookshelfFolder[] = []
  const pushIfChanged = (folder: BookshelfFolder, parentId: string | null, sortOrder: number) => {
    const original = originals.get(folder.id) ?? folder
    if ((original.parentId ?? null) === parentId && original.sortOrder === sortOrder) {
      return
    }
    changed.push({
      ...original,
      parentId,
      sortOrder,
      updateDate: now,
    })
  }

  if (oldParentId !== nextParentId) {
    childrenOf(folders, oldParentId)
      .filter((folder) => folder.id !== sourceId)
      .forEach((folder, index) => pushIfChanged(folder, oldParentId, index))
  }
  nextSiblings.forEach((folder, index) => {
    pushIfChanged(folder, folder.id === sourceId ? nextParentId : (folder.parentId ?? null), index)
  })
  return changed
}
