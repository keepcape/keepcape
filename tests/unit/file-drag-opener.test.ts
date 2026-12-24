import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { useFileDragOpener } from '@/components/bookshelf/useFileDragOpener'
import type { IBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { DomNotifier } from '@/notifier/DomNotifier'
import { useWorkspaceStore } from '@/stores/useWorkspaceStore'

const dragPorts = {} as IBookshelfPorts

const Harness = defineComponent({
  setup() {
    const { overlay } = useFileDragOpener(() => dragPorts)
    return { overlay }
  },
  template: '<div v-if="overlay" data-id="file-drag-overlay" />',
})

const fileDrag = (type: string, file?: File, kinds: string[] = file ? ['Files'] : ['text/plain']) => {
  const event = new Event(type, { bubbles: true, cancelable: true }) as DragEvent
  Object.defineProperty(event, 'clientX', { value: 12 })
  Object.defineProperty(event, 'clientY', { value: 24 })
  Object.defineProperty(event, 'dataTransfer', {
    value: {
      types: kinds,
      files: file ? [file] : [],
      dropEffect: 'none',
    },
  })
  return event
}

const pointAt = (node: Element | null) => {
  Object.defineProperty(document, 'elementFromPoint', {
    configurable: true,
    value: () => node,
  })
}

const mountHarness = () => {
  const pinia = createPinia()
  setActivePinia(pinia)
  const bookshelf = useBookshelfStore()
  const workspace = useWorkspaceStore()
  const openExternalFile = vi.spyOn(bookshelf, 'openExternalFile').mockResolvedValue(undefined)
  const wrapper = mount(Harness, {
    attachTo: document.body,
    global: { plugins: [pinia] },
  })
  return { wrapper, bookshelf, workspace, openExternalFile }
}

describe('file drag opener', () => {
  const extras: HTMLElement[] = []

  afterEach(() => {
    for (const node of extras.splice(0)) {
      node.remove()
    }
    Reflect.deleteProperty(document, 'elementFromPoint')
    vi.restoreAllMocks()
  })

  it('ignores drags that are not files', () => {
    const { wrapper, openExternalFile } = mountHarness()
    const frame = document.createElement('iframe')
    frame.style.pointerEvents = 'auto'
    document.body.append(frame)
    extras.push(frame)

    const dragover = fileDrag('dragover')
    document.dispatchEvent(dragover)

    expect(dragover.defaultPrevented).toBe(false)
    expect(openExternalFile).not.toHaveBeenCalled()
    expect(frame.style.pointerEvents).toBe('auto')
    expect(wrapper.find('[data-id="file-drag-overlay"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('opens an allowed file and activates the column under the pointer', () => {
    const { wrapper, workspace, openExternalFile } = mountHarness()
    const firstId = workspace.activeColumnId
    const columnId = workspace.addColumn()
    if (firstId) {
      workspace.setActiveColumn(firstId)
    }
    const column = document.createElement('section')
    column.dataset.id = 'workspace-column'
    column.dataset.columnId = columnId ?? ''
    document.body.append(column)
    extras.push(column)
    pointAt(column)

    const file = new File(['epub'], 'story.epub', { type: 'application/epub+zip' })
    document.dispatchEvent(fileDrag('dragenter', file))
    document.dispatchEvent(fileDrag('drop', file))

    expect(workspace.activeColumnId).toBe(columnId)
    expect(openExternalFile).toHaveBeenCalledTimes(1)
    expect(openExternalFile.mock.calls[0]?.[1]).toBeInstanceOf(File)
    expect((openExternalFile.mock.calls[0]?.[1] as File).name).toBe('story.epub')
    expect(openExternalFile.mock.calls[0]?.[2]).toEqual({ offerShelf: true })
    expect(wrapper.find('[data-id="file-drag-overlay"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('reports an unsupported extension and does not open it', () => {
    const { wrapper, openExternalFile } = mountHarness()
    const error = vi.spyOn(DomNotifier.prototype, 'error').mockImplementation(() => undefined)
    const file = new File(['bin'], 'notes.docx')
    document.dispatchEvent(fileDrag('drop', file))

    expect(openExternalFile).not.toHaveBeenCalled()
    expect(error).toHaveBeenCalledWith('Unsupported file type: .docx')
    wrapper.unmount()
  })

  it('restores iframe pointer events after the file is dropped', () => {
    const { wrapper } = mountHarness()
    const frame = document.createElement('iframe')
    frame.style.pointerEvents = 'auto'
    document.body.append(frame)
    extras.push(frame)
    const file = new File(['epub'], 'story.epub')

    document.dispatchEvent(fileDrag('dragenter', file))
    expect(frame.style.pointerEvents).toBe('none')

    document.dispatchEvent(fileDrag('drop', file))
    expect(frame.style.pointerEvents).toBe('auto')
    wrapper.unmount()
  })
})
