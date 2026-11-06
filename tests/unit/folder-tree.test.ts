import { describe, expect, it } from 'vitest'
import {
  ALL_FOLDER_ID,
  UNCATEGORIZED_FOLDER_ID,
  type BookshelfFolder,
  type BookshelfItem,
} from '@/bookshelf/types'
import {
  clampFolderTreeWidth,
  FOLDER_TREE_MAX_WIDTH,
  FOLDER_TREE_MIN_WIDTH,
  FOLDER_TREE_WIDTH,
} from '@/bookshelf/bookshelfLayout'
import {
  buildFolderTree,
  canDropFolder,
  collectDescendantIds,
  countMatchingBooksByFolder,
  defaultExpandedFolderIds,
  flattenFolderOptions,
  matchesSelectedFolder,
  planFolderMove,
} from '@/bookshelf/folderTree'

const folder = (overrides: Partial<BookshelfFolder> & Pick<BookshelfFolder, 'id' | 'name'>): BookshelfFolder => ({
  parentId: null,
  sortOrder: 0,
  ...overrides,
})

const book = (overrides: Partial<BookshelfItem> = {}): BookshelfItem => ({
  fileName: 'a.epub',
  ...overrides,
})

describe('folder tree', () => {
  it('collects descendants of a folder', () => {
    const folders = [
      folder({ id: 'root', name: 'Root' }),
      folder({ id: 'child', name: 'Child', parentId: 'root' }),
      folder({ id: 'leaf', name: 'Leaf', parentId: 'child' }),
      folder({ id: 'other', name: 'Other' }),
    ]
    expect([...collectDescendantIds(folders, 'root')].sort()).toEqual(['child', 'leaf'])
  })

  it('matches the selected folder including its subtree', () => {
    const descendants = new Set(['child'])
    expect(matchesSelectedFolder(book(), ALL_FOLDER_ID, descendants)).toBe(true)
    expect(matchesSelectedFolder(book(), UNCATEGORIZED_FOLDER_ID, descendants)).toBe(true)
    expect(matchesSelectedFolder(book({ folderId: 'root' }), UNCATEGORIZED_FOLDER_ID, descendants)).toBe(false)
    expect(matchesSelectedFolder(book({ folderId: 'root' }), 'root', descendants)).toBe(true)
    expect(matchesSelectedFolder(book({ folderId: 'child' }), 'root', descendants)).toBe(true)
    expect(matchesSelectedFolder(book({ folderId: 'other' }), 'root', descendants)).toBe(false)
  })

  it('keeps empty folders when pruning is off', () => {
    const folders = [
      folder({ id: 'keep', name: 'Keep' }),
      folder({ id: 'empty', name: 'Empty' }),
    ]
    const tree = buildFolderTree(folders, countMatchingBooksByFolder([book({ folderId: 'keep' })]), false)
    expect(tree.map((node) => node.id)).toEqual([
      'empty',
      'keep',
    ])
    expect(tree.find((node) => node.id === 'empty')?.count).toBe(0)
  })

  it('prunes empty folders but keeps ancestors of matching books', () => {
    const folders = [
      folder({ id: 'keep', name: 'Keep' }),
      folder({ id: 'child', name: 'Child', parentId: 'keep' }),
      folder({ id: 'empty', name: 'Empty' }),
    ]
    const tree = buildFolderTree(
      folders,
      countMatchingBooksByFolder([book({ folderId: 'child' }), book()]),
    )
    expect(tree.map((node) => node.id)).toEqual([
      UNCATEGORIZED_FOLDER_ID,
      'keep',
    ])
    expect(tree[0]?.count).toBe(1)
    const keep = tree[1]
    expect(keep?.count).toBe(1)
    expect(keep?.children.map((node) => node.id)).toEqual(['child'])
  })

  it('omits uncategorized when its count is 0', () => {
    const tree = buildFolderTree([], new Map())
    expect(tree).toEqual([])
  })

  it('keeps uncategorized when it has matching books', () => {
    const tree = buildFolderTree([], countMatchingBooksByFolder([book()]))
    expect(tree.map((node) => node.id)).toEqual([UNCATEGORIZED_FOLDER_ID])
    expect(tree[0]?.isVirtual).toBe(true)
    expect(tree[0]?.count).toBe(1)
  })

  it('expands the first two folder levels by default', () => {
    const folders = [
      folder({ id: 'a', name: 'A' }),
      folder({ id: 'b', name: 'B', parentId: 'a' }),
      folder({ id: 'c', name: 'C', parentId: 'b' }),
    ]
    expect(defaultExpandedFolderIds(folders)).toEqual(['a', 'b'])
  })

  it('flattens folders for the move-to picker', () => {
    const folders = [
      folder({ id: 'a', name: 'A', sortOrder: 1 }),
      folder({ id: 'b', name: 'B', parentId: 'a' }),
    ]
    expect(flattenFolderOptions(folders)).toEqual([
      { id: 'a', name: 'A', depth: 0 },
      { id: 'b', name: 'B', depth: 1 },
    ])
  })
})

describe('folder tree width', () => {
  it('clamps to the default range when page width is unknown', () => {
    expect(clampFolderTreeWidth(Number.NaN)).toBe(FOLDER_TREE_WIDTH)
    expect(clampFolderTreeWidth(80)).toBe(FOLDER_TREE_MIN_WIDTH)
    expect(clampFolderTreeWidth(800)).toBe(FOLDER_TREE_MAX_WIDTH)
    expect(clampFolderTreeWidth(240)).toBe(240)
  })

  it('caps width against the current page', () => {
    expect(clampFolderTreeWidth(400, 720)).toBe(288)
  })
})

describe('folder move', () => {
  const tree = [
    folder({ id: 'a', name: 'A', sortOrder: 0 }),
    folder({ id: 'b', name: 'B', sortOrder: 1 }),
    folder({ id: 'c', name: 'C', parentId: 'a', sortOrder: 0 }),
  ]

  it('rejects drops on self, descendants, or before the uncategorized root', () => {
    expect(canDropFolder(tree, 'a', 'a', 'inside')).toBe(false)
    expect(canDropFolder(tree, 'a', 'c', 'before')).toBe(false)
    expect(canDropFolder(tree, 'a', UNCATEGORIZED_FOLDER_ID, 'before')).toBe(false)
    expect(canDropFolder(tree, 'b', UNCATEGORIZED_FOLDER_ID, 'after')).toBe(true)
    expect(canDropFolder(tree, 'b', 'a', 'inside')).toBe(true)
  })

  it('reorders siblings and only returns changed folders', () => {
    const updates = planFolderMove(tree, 'b', 'a', 'before')
    expect(updates).toEqual([
      expect.objectContaining({ id: 'b', parentId: null, sortOrder: 0 }),
      expect.objectContaining({ id: 'a', parentId: null, sortOrder: 1 }),
    ])
  })

  it('nests a folder and appends it to the new parent', () => {
    const updates = planFolderMove(tree, 'b', 'a', 'inside')
    expect(updates).toEqual([
      expect.objectContaining({ id: 'b', parentId: 'a', sortOrder: 1 }),
    ])
  })

  it('moves onto the uncategorized root as a top-level folder', () => {
    const nested = [
      folder({ id: 'a', name: 'A', sortOrder: 0 }),
      folder({ id: 'b', name: 'B', parentId: 'a', sortOrder: 0 }),
    ]
    const afterUncategorized = planFolderMove(nested, 'b', UNCATEGORIZED_FOLDER_ID, 'after')
    expect(afterUncategorized).toEqual([
      expect.objectContaining({ id: 'b', parentId: null, sortOrder: 0 }),
      expect.objectContaining({ id: 'a', parentId: null, sortOrder: 1 }),
    ])
    const insideUncategorized = planFolderMove(nested, 'b', UNCATEGORIZED_FOLDER_ID, 'inside')
    expect(insideUncategorized).toEqual([
      expect.objectContaining({ id: 'b', parentId: null, sortOrder: 1 }),
    ])
  })

  it('returns nothing when the drop does not change order', () => {
    expect(planFolderMove(tree, 'b', 'a', 'after')).toEqual([])
    expect(planFolderMove(tree, 'c', 'a', 'inside')).toEqual([])
  })
})
