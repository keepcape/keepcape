import { EventNames, type IDisposable, type IDocument, type Reader } from '@foxycape/core/kernal'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { checkIsAbsoluteUrl, checkIsBlobUrl } from '@foxycape/core/kernal/common/url'
import { compareTagName, getDocumentBody } from '@foxycape/core/kernal/html/finder'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'

const MEDIA_TAGS = ['OBJECT', 'EMBED', 'IFRAME', 'AUDIO', 'VIDEO']
const MEDIA_SELECTOR = MEDIA_TAGS.join(',')
const SOURCE_ATTRIBUTES = ['src', 'poster', 'data'] as const

type RefreshableElement = HTMLElement & { load?: () => void }

/**
 * Loads embedded audio, video, and object media inside HTML documents.
 * Relative package paths are held in data-* until the element is near the viewport,
 * then resolved through the file parser into a blob URL.
 */
export class HtmlMediaLoader implements IDisposable {
  private readonly blobUrls = new Map<IDocument, string[]>()
  private readonly elementDocs = new Map<Element, IHtmlDocument>()
  private readonly docElements = new Map<IHtmlDocument, Element[]>()
  private intersectionObserver?: IntersectionObserver
  private disposed = false

  constructor(private readonly owner: Reader) {
    this.intersectionObserver = new IntersectionObserver(this.onIntersect, { rootMargin: '1600px' })
    this.owner.events.on(EventNames.DocumentLoad, this.onDocumentLoad)
    this.owner.events.on(EventNames.DocumentDisposing, this.onDocumentDisposing)
  }

  preprocessObjects = async (doc: IDocument) => {
    const ownerDocument = (await (doc as IHtmlDocument).getVirtualContentContainer())?.ownerDocument
    if (!ownerDocument || !getDocumentBody(ownerDocument)) {
      return
    }
    this.prepareMedia(ownerDocument)
  }

  async dispose(): Promise<void> {
    this.disposed = true
    this.owner.events.off(EventNames.DocumentLoad, this.onDocumentLoad)
    this.owner.events.off(EventNames.DocumentDisposing, this.onDocumentDisposing)
    this.intersectionObserver?.disconnect()
    this.intersectionObserver = undefined
    this.revokeAll()
    this.elementDocs.clear()
    this.docElements.clear()
  }

  private prepareMedia = (ownerDocument: Document) => {
    const objects = ownerDocument.querySelectorAll(MEDIA_SELECTOR)
    for (const element of objects) {
      if (compareTagName(element.tagName, 'VIDEO')) {
        const video = element as HTMLElement
        video.removeAttribute('autoplay')
        video.setAttribute('preload', 'none')
        video.style.aspectRatio = '16/9'
        video.style.setProperty('width', '100%')
        video.style.setProperty('height', 'auto')
        video.parentElement?.style.setProperty('height', 'auto', 'important')
      }
      for (const attrName of SOURCE_ATTRIBUTES) {
        this.stashAttribute(element, attrName)
      }
      const sources = element.getElementsByTagName('source')
      for (const source of sources) {
        this.stashAttribute(source, 'src')
      }
    }
  }

  private stashAttribute = (element: Element, attrName: string) => {
    if (element.getAttribute('data-load-state') === 'loaded') {
      return
    }
    const src = element.getAttribute(attrName)
    const dataName = `data-${attrName}`
    if (element.getAttribute(dataName) || !src) {
      return
    }
    element.setAttribute(dataName, src)
    element.setAttribute(attrName, '')
  }

  private onDocumentLoad = (doc: IHtmlDocument) => {
    if (this.disposed || !this.intersectionObserver) {
      return
    }
    const body = getDocumentBody(doc.getContentContainer()?.ownerDocument)
    if (!body) {
      return
    }
    const tracked = this.docElements.get(doc) ?? []
    const elements = body.querySelectorAll(MEDIA_SELECTOR)
    for (const element of elements) {
      if (this.elementDocs.has(element)) {
        continue
      }
      this.elementDocs.set(element, doc)
      tracked.push(element)
      this.intersectionObserver.observe(element)
    }
    if (tracked.length > 0) {
      this.docElements.set(doc, tracked)
    }
  }

  private onDocumentDisposing = (doc: IDocument) => {
    this.unobserve(doc as IHtmlDocument)
    this.revokeDocument(doc)
  }

  private onIntersect = (entries: IntersectionObserverEntry[]) => {
    for (const entry of entries) {
      if (!entry.isIntersecting && entry.intersectionRatio <= 0) {
        continue
      }
      const doc = this.elementDocs.get(entry.target)
      if (!doc) {
        continue
      }
      void this.loadSingleObject(doc, entry.target as HTMLElement)
    }
  }

  private loadSingleObject = async (doc: IHtmlDocument, element: HTMLElement) => {
    if (this.disposed || !element || !MEDIA_TAGS.includes(element.tagName.toUpperCase())) {
      return
    }
    const loadState = element.getAttribute('data-load-state')
    if (loadState === 'loaded' || loadState === 'loading') {
      return
    }
    element.setAttribute('data-load-state', 'loading')

    const srcApplied = await this.loadObject(doc, element, 'src')
    const dataApplied = await this.loadObject(doc, element, 'data')
    const posterApplied = await this.loadObject(doc, element, 'poster')
    let sourceFailed = false
    let sourceApplied = false
    const sources = element.getElementsByTagName('source')
    for (const source of sources) {
      const applied = await this.loadObject(doc, source, 'src')
      sourceFailed = sourceFailed || applied === false
      sourceApplied = sourceApplied || applied === true
    }
    if (srcApplied === false || dataApplied === false || sourceFailed) {
      element.setAttribute('data-load-state', 'failed')
      return
    }
    if (srcApplied === true || dataApplied === true || posterApplied === true || sourceApplied) {
      this.refreshElement(element)
    }
    element.setAttribute('data-load-state', 'loaded')
  }

  /**
   * @returns true when a URL was written, false when resolution failed, undefined when there was nothing to load.
   */
  private loadObject = async (
    doc: IHtmlDocument,
    element: Element,
    attrName: string,
  ): Promise<boolean | undefined> => {
    const current = element.getAttribute(attrName) ?? ''
    const stashed = element.getAttribute(`data-${attrName}`) ?? ''
    const dataUrl = !isNullOrWhiteSpace(stashed) ? stashed : current
    if (!dataUrl) {
      return undefined
    }
    let resolved = dataUrl
    if (!checkIsAbsoluteUrl(dataUrl)) {
      try {
        const blob = await doc.fileParser.getFile(dataUrl, doc.url, 'blob')
        if (!blob || blob.size <= 0) {
          return false
        }
        resolved = URL.createObjectURL(blob)
        this.addBlobUrl(doc, resolved)
      } catch {
        return false
      }
    }
    element.setAttribute(attrName, resolved)
    return true
  }

  private refreshElement = (element: RefreshableElement) => {
    if (!MEDIA_TAGS.includes(element.tagName.toUpperCase())) {
      return
    }
    element.load?.()
  }

  private addBlobUrl = (doc: IDocument, url: string) => {
    if (!checkIsBlobUrl(url)) {
      return
    }
    const urls = this.blobUrls.get(doc)
    if (urls) {
      urls.push(url)
      return
    }
    this.blobUrls.set(doc, [url])
  }

  private unobserve = (doc: IHtmlDocument) => {
    const elements = this.docElements.get(doc) ?? []
    for (const element of elements) {
      this.elementDocs.delete(element)
      this.intersectionObserver?.unobserve(element)
    }
    this.docElements.delete(doc)
  }

  private revokeDocument = (doc: IDocument) => {
    const urls = this.blobUrls.get(doc)
    if (!urls) {
      return
    }
    for (const url of urls) {
      if (checkIsBlobUrl(url)) {
        URL.revokeObjectURL(url)
      }
    }
    this.blobUrls.delete(doc)
  }

  private revokeAll = () => {
    for (const doc of this.blobUrls.keys()) {
      this.revokeDocument(doc)
    }
  }
}
