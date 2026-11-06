import type { IDocument, Reader } from '@foxycape/core/kernal'
import { EventNames } from '@foxycape/core/kernal'
import { ReaderHub } from '@foxycape/core/ReaderHub'

export type SearchShortcutControllerOptions = {
  isOpen: () => boolean
  toggle: () => void
  close: () => void
}

export const isFindShortcut = (event: KeyboardEvent): boolean => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) {
    return false
  }
  return event.code === 'KeyF' || event.key === 'f' || event.key === 'F'
}

export const isShortcutFormField = (target: EventTarget | null): boolean => {
  if (!target || typeof target !== 'object') {
    return false
  }
  const element = target as { isContentEditable?: boolean; tagName?: string }
  const tagName = element.tagName
  return (
    element.isContentEditable === true ||
    tagName === 'INPUT' ||
    tagName === 'TEXTAREA' ||
    tagName === 'SELECT'
  )
}

/**
 * Ctrl/Cmd+F for the reader search bar: host window plus iframe documents.
 * Native find is suppressed with capture-phase preventDefault.
 */
export class SearchShortcutController {
  private readonly boundIframeDocs = new WeakSet<Document>()
  private readonly boundIframeDocList: Document[] = []

  constructor(
    private readonly reader: Reader,
    private readonly options: SearchShortcutControllerOptions,
  ) {}

  mount = (): void => {
    window.addEventListener('keydown', this.onKeydownCapture, true)
    this.reader.events.on(EventNames.DocumentLoad, this.onDocumentLoad)
    this.reader.events.on(EventNames.DocumentDisposing, this.onDocumentDisposing)
    this.bindLoadedDocuments()
  }

  unmount = (): void => {
    window.removeEventListener('keydown', this.onKeydownCapture, true)
    this.reader.events.off(EventNames.DocumentLoad, this.onDocumentLoad)
    this.reader.events.off(EventNames.DocumentDisposing, this.onDocumentDisposing)
    this.unbindLoadedDocuments()
  }

  private onDocumentLoad = (doc: IDocument): void => {
    this.bindIframeDocument(doc)
  }

  private onDocumentDisposing = (doc: IDocument): void => {
    this.unbindIframeDocument(doc)
  }

  private onKeydownCapture = (event: Event): void => {
    const keyboardEvent = event as KeyboardEvent
    if (isFindShortcut(keyboardEvent)) {
      this.onFindShortcut(keyboardEvent)
      return
    }
    if (!this.options.isOpen()) {
      return
    }
    if (keyboardEvent.key !== 'Escape' && keyboardEvent.code !== 'Escape') {
      return
    }
    keyboardEvent.preventDefault()
    keyboardEvent.stopPropagation()
    this.options.close()
  }

  private onFindShortcut = (event: KeyboardEvent): void => {
    const focused = ReaderHub.getFocusReader()
    if (focused && focused.id !== this.reader.id) {
      return
    }
    if (!this.options.isOpen() && isShortcutFormField(event.target)) {
      return
    }
    event.preventDefault()
    event.stopPropagation()
    this.options.toggle()
  }

  private bindIframeDocument = (doc: IDocument): void => {
    const ownerDocument = doc.getContentContainer()?.ownerDocument
    if (!ownerDocument || ownerDocument === document) {
      return
    }
    if (this.boundIframeDocs.has(ownerDocument)) {
      return
    }
    this.boundIframeDocs.add(ownerDocument)
    this.boundIframeDocList.push(ownerDocument)
    ownerDocument.addEventListener('keydown', this.onKeydownCapture, true)
  }

  private unbindIframeDocument = (doc: IDocument): void => {
    const ownerDocument = doc.getContentContainer()?.ownerDocument
    if (!ownerDocument || ownerDocument === document) {
      return
    }
    if (!this.boundIframeDocs.has(ownerDocument)) {
      return
    }
    this.boundIframeDocs.delete(ownerDocument)
    const index = this.boundIframeDocList.indexOf(ownerDocument)
    if (index >= 0) {
      this.boundIframeDocList.splice(index, 1)
    }
    ownerDocument.removeEventListener('keydown', this.onKeydownCapture, true)
  }

  private bindLoadedDocuments = (): void => {
    const renderer = this.reader.getRenderer()
    const loaded = renderer?.getLoadedDocuments() ?? renderer?.getDocuments() ?? []
    for (const doc of loaded) {
      this.bindIframeDocument(doc)
    }
  }

  private unbindLoadedDocuments = (): void => {
    for (const ownerDocument of this.boundIframeDocList.splice(0)) {
      this.boundIframeDocs.delete(ownerDocument)
      ownerDocument.removeEventListener('keydown', this.onKeydownCapture, true)
    }
  }
}
