import { onBeforeUnmount, onMounted, ref } from 'vue'
import { getExtension } from '@foxycape/core/kernal/common/path'
import { IMPORT_PANEL_SELECTOR } from '@/bookshelf/import/importDrop'
import { formatCatalogExtensions } from '@/mediaTypes/formatCatalog'
import { useBookshelfStore } from '@/bookshelf/useBookshelfStore'
import { useLocale } from '@/i18n'
import { DomNotifier } from '@/notifier/DomNotifier'
import { useWorkspaceStore } from '@/stores/useWorkspaceStore'
import type { IBookshelfPorts } from '@/bookshelf/IBookshelfPorts'

export type FileDragOverlay = {
  top: number
  left: number
  width: number
  height: number
}

const FILE_DRAG_TYPE = 'Files'
const COLUMN_SELECTOR = '[data-id="workspace-column"]'
const BOOKSHELF_SELECTOR = '[data-id="bookshelf-page"]'

export const isExternalFileDrag = (event: DragEvent) => {
  const types = event.dataTransfer?.types
  if (!types) {
    return false
  }
  return Array.from(types).includes(FILE_DRAG_TYPE)
}

export const isAllowedDragExtension = (extension: string) => {
  const normalized = extension.toLowerCase()
  return formatCatalogExtensions().some((item) => item === normalized)
}

const columnFrom = (node: Element | null) => {
  const column = node?.closest(COLUMN_SELECTOR)
  return column instanceof HTMLElement ? column : null
}

const zoneFrom = (node: Element | null) => {
  const column = columnFrom(node)
  if (column) {
    return column
  }
  const bookshelf = node?.closest(BOOKSHELF_SELECTOR)
  return bookshelf instanceof HTMLElement ? bookshelf : null
}

const overlayFrom = (zone: HTMLElement): FileDragOverlay => {
  const rect = zone.getBoundingClientRect()
  return {
    top: rect.top,
    left: rect.left,
    width: rect.width,
    height: rect.height,
  }
}

export const useFileDragOpener = (ports: () => IBookshelfPorts | undefined) => {
  const overlay = ref<FileDragOverlay | null>(null)
  const workspace = useWorkspaceStore()
  const bookshelf = useBookshelfStore()
  const { t } = useLocale()
  const notifier = new DomNotifier()
  let depth = 0
  const mutedFrames = new Map<HTMLIFrameElement, string>()

  const muteIframes = (ownerDocument: Document) => {
    const frames = ownerDocument.getElementsByTagName('iframe')
    for (let index = 0; index < frames.length; index += 1) {
      const frame = frames.item(index)
      if (!frame) {
        continue
      }
      if (!mutedFrames.has(frame)) {
        mutedFrames.set(frame, frame.style.pointerEvents)
        frame.style.pointerEvents = 'none'
      }
      try {
        const nested = frame.contentDocument
        if (nested) {
          muteIframes(nested)
        }
      } catch {
        // Cross-origin frames cannot be walked.
      }
    }
  }

  const restoreIframes = () => {
    for (const [frame, previous] of mutedFrames) {
      frame.style.pointerEvents = previous
    }
    mutedFrames.clear()
  }

  const resetDrag = () => {
    depth = 0
    overlay.value = null
    restoreIframes()
  }

  const hitAt = (event: DragEvent) => {
    const ownerDocument = event.view?.document ?? document
    if (typeof ownerDocument.elementFromPoint !== 'function') {
      return null
    }
    return ownerDocument.elementFromPoint(event.clientX, event.clientY)
  }

  const updateOverlay = (event: DragEvent) => {
    const zone = zoneFrom(hitAt(event))
    overlay.value = zone ? overlayFrom(zone) : null
  }

  const onDragEnter = (event: DragEvent) => {
    if (!isExternalFileDrag(event)) {
      return
    }
    event.preventDefault()
    depth += 1
    muteIframes(event.view?.document ?? document)
    updateOverlay(event)
  }

  const onDragOver = (event: DragEvent) => {
    if (!isExternalFileDrag(event)) {
      return
    }
    event.preventDefault()
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'copy'
    }
    muteIframes(event.view?.document ?? document)
    updateOverlay(event)
  }

  const onDragLeave = (event: DragEvent) => {
    if (!isExternalFileDrag(event)) {
      return
    }
    event.preventDefault()
    depth = Math.max(0, depth - 1)
    if (depth === 0) {
      resetDrag()
    }
  }

  const onDrop = (event: DragEvent) => {
    if (!isExternalFileDrag(event)) {
      return
    }
    event.preventDefault()
    const target = event.target
    const targetElement =
      target instanceof Element ? target : target instanceof Node ? target.parentElement : null
    const inImportPanel = Boolean(targetElement?.closest(IMPORT_PANEL_SELECTOR))
    const columnId = columnFrom(hitAt(event))?.dataset.columnId
    const file = event.dataTransfer?.files?.[0]
    resetDrag()
    if (inImportPanel || !file) {
      return
    }
    const extension = getExtension(file.name, true) || ''
    if (!isAllowedDragExtension(extension)) {
      notifier.error(
        t('reader.unsupportedDragFile', 'Unsupported file type: {extension}', { extension }),
      )
      return
    }
    if (columnId) {
      workspace.setActiveColumn(columnId)
    }
    const shelfPorts = ports()
    if (!shelfPorts) {
      return
    }
    void bookshelf.openExternalFile(shelfPorts, file, { offerShelf: true })
  }

  const onDragEnd = () => {
    if (depth === 0 && !overlay.value && mutedFrames.size === 0) {
      return
    }
    resetDrag()
  }

  onMounted(() => {
    document.addEventListener('dragenter', onDragEnter, true)
    document.addEventListener('dragover', onDragOver, true)
    document.addEventListener('dragleave', onDragLeave, true)
    document.addEventListener('drop', onDrop, true)
    document.addEventListener('dragend', onDragEnd, true)
  })

  onBeforeUnmount(() => {
    document.removeEventListener('dragenter', onDragEnter, true)
    document.removeEventListener('dragover', onDragOver, true)
    document.removeEventListener('dragleave', onDragLeave, true)
    document.removeEventListener('drop', onDrop, true)
    document.removeEventListener('dragend', onDragEnd, true)
    resetDrag()
  })

  return { overlay }
}
