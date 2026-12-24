import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'
import { IMPORT_PANEL_SELECTOR } from '@/bookshelf/import/importDrop'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { isReadingBackgroundBusy } from '@/fulltext-translate/readingBackground/flight'
import { getHostContext } from '@/hostContext'
import { useWorkspaceStore } from '@/stores'
import { isDirectory } from './commands'
import { grantBookmark } from './scopedBookmarks'

const isSupportedBook = (path: string) => {
  const name = path.split(/[/\\]/).pop() ?? path
  const extension = getExtension(name, true) || ''
  return formatCatalogExtensions().some((item) => item === extension)
}

const hitsImportPanel = (position: { x: number; y: number }) => {
  const scale = window.devicePixelRatio || 1
  const node = document.elementFromPoint(position.x / scale, position.y / scale)
  return Boolean(node?.closest(IMPORT_PANEL_SELECTOR))
}

const shelfPorts = () =>
  toBookshelfPorts(getHostContext(), {
    workspace: useWorkspaceStore(),
    isBookBusy: isReadingBackgroundBusy,
  })

const openBook = (path: string) => {
  void useBookshelfStore().openExternalFile(shelfPorts(), path, { offerShelf: true })
}

const importDropped = async (paths: string[]) => {
  const bookshelf = useBookshelfStore()
  const files: string[] = []
  const directories: string[] = []
  for (const path of paths) {
    if (await isDirectory(path)) {
      directories.push(path)
      continue
    }
    if (isSupportedBook(path)) {
      files.push(path)
    }
  }
  if (files.length > 0) {
    await bookshelf.importHandles(shelfPorts(), files)
  }
  if (directories.length > 0) {
    await bookshelf.importDirectoryHandles(shelfPorts(), directories)
  }
}

export const bindDesktopOpen = async () => {
  await listen<string>('open-external-file', (event) => {
    if (event.payload) {
      openBook(event.payload)
    }
  })
  const pending = await invoke<string | null>('take_pending_open')
  if (pending) {
    openBook(pending)
  }
  await getCurrentWebview().onDragDropEvent((event) => {
    if (event.payload.type !== 'drop' || event.payload.paths.length === 0) {
      return
    }
    const { paths, position } = event.payload
    void (async () => {
      for (const dropped of paths) {
        await grantBookmark(dropped)
      }
      if (hitsImportPanel(position)) {
        await importDropped(paths)
        return
      }
      const book = paths.find((path) => isSupportedBook(path))
      if (book) {
        openBook(book)
      }
    })()
  })
}
