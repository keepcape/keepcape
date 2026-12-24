import { EventNames, type IDisposable, type IDocument, type Reader } from '@foxycape/core/kernal'
import type { HistoryTarget, IMobileHistoryPort } from '@/reader-api/IMobileHistoryPort'
import { exitContentFullscreen } from './exitContentFullscreen'

/**
 * Keeps one history entry while a video inside a content iframe is fullscreen.
 * The back button pops that entry and only leaves fullscreen. Leaving fullscreen
 * from the player control removes the same entry.
 */
export class HtmlVideoFullscreenHistory implements IDisposable {
  private readonly target: HistoryTarget = {}
  private readonly boundDocuments = new Set<Document>()
  private tracking = false
  private disposed = false

  constructor(
    private readonly owner: Reader,
    private readonly history?: IMobileHistoryPort,
  ) {
    this.owner.events.on(EventNames.DocumentLoad, this.onDocumentLoad)
    this.owner.events.on(EventNames.DocumentDisposing, this.onDocumentDisposing)
  }

  async dispose(): Promise<void> {
    this.disposed = true
    this.owner.events.off(EventNames.DocumentLoad, this.onDocumentLoad)
    this.owner.events.off(EventNames.DocumentDisposing, this.onDocumentDisposing)
    for (const iframeDocument of this.boundDocuments) {
      iframeDocument.removeEventListener('fullscreenchange', this.onFullscreenChange)
    }
    this.boundDocuments.clear()
    this.releaseHistory()
  }

  private onDocumentLoad = (doc: IDocument) => {
    const iframeDocument = doc.getContentContainer()?.ownerDocument
    if (!iframeDocument || iframeDocument === document || this.boundDocuments.has(iframeDocument)) {
      return
    }
    iframeDocument.addEventListener('fullscreenchange', this.onFullscreenChange)
    this.boundDocuments.add(iframeDocument)
  }

  private onDocumentDisposing = (doc: IDocument) => {
    const iframeDocument = doc.getContentContainer()?.ownerDocument
    if (!iframeDocument) {
      return
    }
    iframeDocument.removeEventListener('fullscreenchange', this.onFullscreenChange)
    this.boundDocuments.delete(iframeDocument)
  }

  private onFullscreenChange = () => {
    if (this.disposed) {
      return
    }
    if (this.hasIframeFullscreen()) {
      this.rememberHistory()
      return
    }
    this.releaseHistory()
  }

  private hasIframeFullscreen = () => {
    for (const iframeDocument of this.boundDocuments) {
      if (iframeDocument.fullscreenElement) {
        return true
      }
    }
    return false
  }

  private rememberHistory = () => {
    if (this.tracking || !this.history) {
      return
    }
    this.tracking = true
    this.target.closed = false
    this.history.pushHistoryState(this.target, () => {
      exitContentFullscreen()
    })
  }

  private releaseHistory = () => {
    if (!this.tracking) {
      return
    }
    this.tracking = false
    this.history?.historyBack(this.target)
  }
}
