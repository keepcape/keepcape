import { describe, expect, it, vi } from 'vitest'
import { walkImportFolderTree } from '@/bookshelf/importFolderTree'

describe('walkImportFolderTree', () => {
  it('skips a directory whose subtree has no matching files', async () => {
    const ensureFolder = vi.fn()
    const importFile = vi.fn()
    await walkImportFolderTree('Empty', null, ['.epub'], {
      checkContainFiles: async () => false,
      getDirectoryName: async () => 'Empty',
      getFiles: async () => [],
      getDirectories: async () => [],
      ensureFolder,
      importFile,
    })
    expect(ensureFolder).not.toHaveBeenCalled()
    expect(importFile).not.toHaveBeenCalled()
  })

  it('creates folders then imports files before walking children', async () => {
    const order: string[] = []
    await walkImportFolderTree('Books', null, ['.epub'], {
      checkContainFiles: async (directory) => directory === 'Books' || directory === 'Books/SciFi',
      getDirectoryName: async (directory) => (directory === 'Books' ? 'Books' : 'SciFi'),
      getFiles: async (directory) =>
        directory === 'Books' ? ['Books/a.epub'] : ['Books/SciFi/b.epub'],
      getDirectories: async (directory) => (directory === 'Books' ? ['Books/SciFi'] : []),
      ensureFolder: async (name, parentId) => {
        order.push(`folder:${name}:${parentId ?? 'root'}`)
        return name === 'Books' ? 'id-books' : 'id-scifi'
      },
      importFile: async (handle, folderId) => {
        order.push(`file:${handle}:${folderId}`)
      },
    })
    expect(order).toEqual([
      'folder:Books:root',
      'file:Books/a.epub:id-books',
      'folder:SciFi:id-books',
      'file:Books/SciFi/b.epub:id-scifi',
    ])
  })

  it('stops walking after isCancelled becomes true', async () => {
    let imported = 0
    const importFile = vi.fn(async () => {
      imported += 1
    })
    await walkImportFolderTree('Books', null, ['.epub'], {
      checkContainFiles: async () => true,
      getDirectoryName: async () => 'Books',
      getFiles: async () => ['a.epub', 'b.epub'],
      getDirectories: async () => ['Books/SciFi'],
      ensureFolder: async () => 'id-books',
      importFile,
      isCancelled: () => imported >= 1,
    })
    expect(importFile).toHaveBeenCalledTimes(1)
  })
})
