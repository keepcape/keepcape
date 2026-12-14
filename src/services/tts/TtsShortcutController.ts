import type { IDocument, Reader } from '@foxycape/core/kernal'
import { EventNames } from '@foxycape/core/kernal'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { isShortcutFormField } from '@/services/search/SearchShortcutController'

export type TtsShortcutControllerOptions = {
  onSpace: () => void
}

const isSpaceShortcut = (event: KeyboardEvent): boolean => {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
    return false
  }
  return event.code === 'Space'
}

const isShortcutButtonOrLink = (target: EventTarget | null): boolean => {
  if (!target || typeof target !== 'object') {
    return false
  }
  const element = target as { tagName?: string; closest?: (selector: string) => unknown }
  const tagName = element.tagName
  if (tagName === 'BUTTON' || tagName === 'A') {
    return true
  }
  if (typeof element.closest !== 'function') {
    return false
  }
  return !!element.closest('button, a, [role="button"]')
}

/**
 * Space toggles read-aloud on the focused reader.
 * Host window and content iframes are both listened to, and iframe listeners
 * are removed when the document is disposed.
 */
export class TtsShortcutController {
  private readonly boundIframeDocs = new WeakSet<Document>()
  private readonly boundIframeDocList: Document[] = []

  constructor(
    private readonly reader: Reader,
    private readonly options: TtsShortcutControllerOptions,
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
    if (!isSpaceShortcut(keyboardEvent)) {
      return
    }
    const focused = ReaderHub.getFocusReader() ?? ReaderHub.getActiveReader()
    if (!focused || focused.id !== this.reader.id) {
      return
    }
    if (isShortcutFormField(keyboardEvent.target) || isShortcutButtonOrLink(keyboardEvent.target)) {
      return
    }
    keyboardEvent.preventDefault()
    keyboardEvent.stopPropagation()
    this.options.onSpace()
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
