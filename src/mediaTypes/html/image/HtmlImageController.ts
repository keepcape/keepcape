import {
  EventNames,
  ExtractImageOptions,
  FileLocation,
  ImageActionDescriptor,
  asyncDebounce,
  type IDisposable,
  type IDocument,
  type ImageDescriptor,
} from '@foxycape/core/kernal'
import { checkIsBlobUrl } from '@foxycape/core/kernal/common/url'
import { normalizeBaseRectsInDisplayWindow } from '@foxycape/core/kernal/html/geometry'
import { existsElement, injectCssContent } from '@foxycape/core/kernal/html/injector'
import type { CustomHtmlOptions } from '../CustomHtmlOptions'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { getElementByNameAndIndex } from '@foxycape/core/kernal/html/finder'
import { getTextOffsetInElement } from '@foxycape/core/kernal/html/selection'
import { rangeToReflowableContentRange } from '@/mediaTypes/html/marker/HtmlTextHighlighter'
import {
  ImageViewer,
  type ImageViewerChromeSource,
  type ImageViewerItem,
  type ImageViewerShare,
} from '@/image/viewer'
import { IMAGE_ICONS } from '@/image/imageIcons'
import type { ICollectedImage } from '@/image/ICollectedImage'
import type { IMarker } from '@/services/mark/IMarker'
import type { IReaderMarkerLookup } from '@/services/mark/IReaderMarkerLookup'
import type { ISaveImage } from '@/image/ISaveImage'
import type { IMobileHistoryPort } from '@/reader-api/IMobileHistoryPort'
import { asReaderThemeProvider } from '@/theme/ReaderThemeProvider'
import { parseCssColorAlpha } from '@/theme/content-text-color'
import {
  createImageLensToolbar,
  HIDE_LENS_DELAY_MS,
  LENS_BUTTON_SIZE_PX,
  LENS_INSET_PX,
  LENS_TOOLBAR_WIDTH_PX,
  type ImageLensToolbar,
} from '@/image/toolbar'
import { createDiv, setCssStyles } from '@/image/dom'
import { composeImageAskContext } from '@/image/askAi/imageAskContext'
import type { IAskAiImage } from '@/image/askAi/IAskAiImage'
import { createImageCitation } from '@/storage/models/citation'
import { prepareChatImageFromBlob, type ChatImagePorts } from '@/image/prepareChatImages'
import { getSimpleId } from '@/reader-api/getSimpleId'
import { clipNearbyText } from '@/lib/clipNearbyText'
import lensCss from '@/image/toolbar/lens.css?raw'
import { isHtmlPlaceholderImageUrl } from '@foxycape/core/mediaTypes/html/renderer/image/htmlImagePlaceholderUrl'
import {
  collectHtmlDocImages,
  collectHtmlRendererImages,
  createHtmlImageDescriptor,
  getHtmlImageAccessibleUrl,
  getHtmlImageSize,
  isHtmlImageElement,
  isLensHtmlImage,
  isReadyImageUrl,
  toViewportRect,
  type ProbeImageSize,
} from './collectHtmlImages'
import { prepareViewerImageSource } from './prepareViewerImageSource'

type ImageExportAction = 'download' | 'copy' | 'collect' | 'askAi'

const IMAGE_BRIGHTNESS_ATTR = 'data-keepcape-image-brightness'
const IMAGE_OPACITY_VAR = '--keepcape-image-opacity'
const IMAGE_BRIGHTNESS_CSS = `html[${IMAGE_BRIGHTNESS_ATTR}] img,html[${IMAGE_BRIGHTNESS_ATTR}] image{opacity:var(${IMAGE_OPACITY_VAR})!important;}`

/**
 * Hover/touch lens UI and PhotoSwipe gallery for HTML / EPUB images.
 */
export class HtmlImageController implements IDisposable {
  private readonly surface: HTMLElement
  private readonly lensToolbar: ImageLensToolbar
  private readonly mobileLensHost: HTMLElement
  private imageViewer: ImageViewer | null = null
  private hideLensTimer: number | null = null
  private isPointerOverLens = false
  private currentDoc: IDocument | null = null
  private currentDescriptor: ImageDescriptor | null = null
  private currentElement: Element | null = null
  private busyAction: ImageExportAction | null = null
  private readonly descriptorsById = new Map<string, ImageDescriptor>()
  private readonly collectedViewerIds = new Set<string>()
  private openedImageId = ''
  private lastPointer: { clientX: number; clientY: number; view: Window; doc?: IDocument } | null =
    null
  private loadImagesOptions: ExtractImageOptions | null = null
  private readonly supportsHoverLens =
    typeof window !== 'undefined' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches
  private readonly cssId = 'keepcape-image-lens-css'
  private readonly imageBrightnessCssId = 'keepcape-image-brightness-css'

  constructor(
    private readonly renderer: IHtmlRenderer,
    private readonly options: CustomHtmlOptions,
    private readonly probeImageSize: ProbeImageSize,
    private readonly saveImage: ISaveImage,
    private readonly collectedImage: ICollectedImage,
    private readonly share?: ImageViewerShare,
    private readonly chrome?: ImageViewerChromeSource,
    private readonly chatImage?: ChatImagePorts,
    private readonly askAiImage?: IAskAiImage,
    private readonly markerLookup?: IReaderMarkerLookup,
    private readonly history?: IMobileHistoryPort,
  ) {
    this.surface = this.renderer.getRendererContainer()
    if (getComputedStyle(this.surface).position === 'static') {
      this.surface.style.position = 'relative'
    }
    this.lensToolbar = this.createHoverToolbar()
    this.mobileLensHost = createDiv({
      cls: 'keepcape-image-mobile-lenses',
    })
    this.surface.appendChild(this.lensToolbar.root)
    this.surface.appendChild(this.mobileLensHost)
    this.injectLensStyles()
    this.bindEvents()
    this.applyLocaleLabels()
  }

  private get reader() {
    return this.renderer.owner
  }

  private get minWidth() {
    return this.options.imageMinWidth ?? 100
  }

  private get minHeight() {
    return this.options.imageMinHeight ?? 100
  }

  private get isEnabled() {
    if (!this.supportsHoverLens) {
      return true
    }
    return this.options.enableViewHtmlImages !== false
  }

  clearPreviewUi = () => {
    this.hideLensNow()
    this.mobileLensHost.replaceChildren()
  }

  tryOpenFromTarget = async (target: Element | null, doc?: IDocument): Promise<boolean> => {
    if (!this.isEnabled || !target) {
      return false
    }
    const image = isHtmlImageElement(target) ? target : target.closest?.('img, image')
    if (!image || !isHtmlImageElement(image) || !isLensHtmlImage(image)) {
      return false
    }
    const resolvedDoc =
      doc ?? this.renderer.getFirstVisibleDocument() ?? this.renderer.getDocuments()[0]
    if (!resolvedDoc) {
      return false
    }
    const descriptor = createHtmlImageDescriptor(resolvedDoc, image)
    if (!descriptor) {
      return false
    }
    await this.openViewer(resolvedDoc, descriptor)
    return true
  }

  private injectLensStyles() {
    if (!existsElement(document.head, this.cssId) && lensCss) {
      injectCssContent(document.head, String(lensCss), false, this.cssId)
    }
  }

  private getLensLabels() {
    const locale = this.reader.locale
    return {
      browse: locale.getText('html_image_browse', 'View image'),
      more: locale.getText('html_image_more', 'More'),
      collect: locale.getText('html_image_menu_collect', 'Collect image'),
      uncollect: locale.getText('html_image_menu_uncollect', 'Remove collected image'),
      download: locale.getText('html_image_menu_download', 'Download image'),
      copy: locale.getText('html_image_menu_copy', 'Copy image'),
      askAi: locale.getText('reader.askAi', 'Ask AI'),
    }
  }

  private applyLocaleLabels() {
    this.lensToolbar.applyLabels(this.getLensLabels())
  }

  private createHoverToolbar() {
    return createImageLensToolbar({
      fixed: false,
      labels: this.getLensLabels(),
      handlers: {
        onBrowse: () => {
          void this.openCurrentImage()
        },
        onCollect: () => {
          void this.runCollectCurrent()
        },
        onDownload: () => {
          void this.runExportAction('download')
        },
        onCopy: () => {
          void this.runExportAction('copy')
        },
        onAskAi: () => {
          const doc = this.currentDoc
          const descriptor = this.currentDescriptor
          const element = this.currentElement
          if (!doc || !descriptor) {
            return
          }
          void this.askAiAboutDescriptor(doc, descriptor, element, this.lensToolbar)
        },
        onPointerEnter: () => {
          this.isPointerOverLens = true
          this.cancelHideLens()
        },
        onPointerLeave: () => {
          this.isPointerOverLens = false
          this.lensToolbar.closeMoreMenu()
          this.scheduleHideLens()
        },
      },
    })
  }

  private bindEvents() {
    const events = this.reader.events
    events.on(EventNames.DocumentMouseEnter, this.onDocumentPointer)
    events.on(EventNames.DocumentMouseOver, this.onDocumentPointer)
    events.on(EventNames.DocumentMouseMove, this.onDocumentPointer)
    events.on(EventNames.Pointermove, this.onDocumentPointer)
    events.on(EventNames.DocumentMouseLeave, this.onDocumentImageLeave)
    events.on(EventNames.ImageElementsVisible, this.onImageElementsVisible)
    events.on(EventNames.ReaderOriginalScroll, this.onViewportChange)
    events.on(EventNames.PageChange, this.onViewportChange)
    events.on(EventNames.LayoutChange, this.onViewportChange)
    events.on(EventNames.DocumentSizeChange, this.onViewportChange)
    events.on(EventNames.RendererContainerSizeChange, this.onViewportChange)
    events.on(EventNames.DocumentLoad, this.onDocumentLoad)
    events.on(EventNames.OptionsChange, this.onOptionsChange)
    events.on(EventNames.ThemeChange, this.onThemeChange)
  }

  private unbindEvents() {
    const events = this.reader.events
    events.off(EventNames.DocumentMouseEnter, this.onDocumentPointer)
    events.off(EventNames.DocumentMouseOver, this.onDocumentPointer)
    events.off(EventNames.DocumentMouseMove, this.onDocumentPointer)
    events.off(EventNames.Pointermove, this.onDocumentPointer)
    events.off(EventNames.DocumentMouseLeave, this.onDocumentImageLeave)
    events.off(EventNames.ImageElementsVisible, this.onImageElementsVisible)
    events.off(EventNames.ReaderOriginalScroll, this.onViewportChange)
    events.off(EventNames.PageChange, this.onViewportChange)
    events.off(EventNames.LayoutChange, this.onViewportChange)
    events.off(EventNames.DocumentSizeChange, this.onViewportChange)
    events.off(EventNames.RendererContainerSizeChange, this.onViewportChange)
    events.off(EventNames.DocumentLoad, this.onDocumentLoad)
    events.off(EventNames.OptionsChange, this.onOptionsChange)
    events.off(EventNames.ThemeChange, this.onThemeChange)
  }

  private onOptionsChange = (key?: string) => {
    if (key === 'enableViewHtmlImages' && !this.isEnabled) {
      this.clearPreviewUi()
    }
    if (!key || key === 'enableImageBrightness' || key === 'contentTextColorAlpha') {
      this.syncImageBrightness()
    }
  }

  private onThemeChange = () => {
    this.syncImageBrightness()
  }

  private syncImageBrightness = () => {
    void this.resolveImageBrightness().then((state) => {
      for (const doc of this.renderer.getDocuments()) {
        this.applyImageBrightness(doc, state)
      }
    })
  }

  private resolveImageBrightness = async () => {
    const enabled = this.options.enableImageBrightness !== false
    const provider = asReaderThemeProvider(await this.reader.services.get('themeProvider'))
    const theme = provider?.getCurrentTheme()
    const isDark = theme?.colorMode === 'dark'
    return {
      enabled: enabled && isDark,
      alpha: parseCssColorAlpha(theme?.contentTextColor ?? '', 1),
    }
  }

  private applyImageBrightness = (
    doc: IHtmlDocument,
    state: { enabled: boolean; alpha: number },
  ) => {
    const ownerDocument = doc.getContentContainer()?.ownerDocument
    const documentElement = ownerDocument?.documentElement
    if (!ownerDocument || !documentElement) {
      return
    }
    if (!state.enabled) {
      documentElement.removeAttribute(IMAGE_BRIGHTNESS_ATTR)
      documentElement.style.removeProperty(IMAGE_OPACITY_VAR)
      return
    }
    documentElement.setAttribute(IMAGE_BRIGHTNESS_ATTR, '')
    documentElement.style.setProperty(IMAGE_OPACITY_VAR, String(state.alpha))
    injectCssContent(documentElement, IMAGE_BRIGHTNESS_CSS, false, this.imageBrightnessCssId)
  }

  private onDocumentLoad = (doc: IHtmlDocument) => {
    void this.resolveImageBrightness().then((state) => {
      this.applyImageBrightness(doc, state)
    })
    if (!this.imageViewer?.isOpen()) {
      return
    }
    void collectHtmlDocImages(doc, { minWidth: 0, minHeight: 0 }, this.probeImageSize).then(
      (descriptors) => {
        if (!this.imageViewer?.isOpen()) {
          return
        }
        this.rememberDescriptors(descriptors)
        this.imageViewer.appendItems(this.viewerItemsForDocument(descriptors, doc.url))
      },
    )
  }

  private onViewportChange = () => {
    if (this.supportsHoverLens) {
      if (this.currentElement) {
        if (!this.placeToolbar(this.currentElement) && !this.isPointerOverLens) {
          this.scheduleHideLens()
        }
      }
      this.delayHitTestLastPointer()
    }
  }

  private onDocumentImageLeave = (payload: unknown) => {
    if (!this.isEnabled) return
    const event = this.toMouseEvent(payload)
    const target = event?.target as Element | null
    if (!this.currentElement || !target) {
      return
    }
    if (target === this.currentElement || this.currentElement.contains(target)) {
      this.scheduleHideLens()
    }
  }

  private isMouseLikeEvent = (value: unknown): value is MouseEvent => {
    if (!value || typeof value !== 'object') {
      return false
    }
    const event = value as { clientX?: unknown; target?: unknown }
    return typeof event.clientX === 'number' && 'target' in event
  }

  private toMouseEvent = (payload: unknown): MouseEvent | null => {
    // Iframe events use another realm's MouseEvent; instanceof MouseEvent is always false.
    if (this.isMouseLikeEvent(payload)) {
      return payload
    }
    if (payload && typeof payload === 'object' && 'e' in payload) {
      const inner = (payload as { e: unknown }).e
      if (this.isMouseLikeEvent(inner)) {
        return inner
      }
    }
    return null
  }

  private onDocumentPointer = (payload: unknown, doc?: IDocument) => {
    const event = this.toMouseEvent(payload)
    if (!event) return
    if (event.view) {
      this.lastPointer = {
        clientX: event.clientX,
        clientY: event.clientY,
        view: event.view,
        doc,
      }
    }
    this.inspectPointerTarget(event.target as Element | null, doc)
  }

  private isLensElement = (element: Element | null) => {
    if (!element?.ownerDocument) {
      return false
    }
    return !!element?.closest('.keepcape-image-toolbar')
  }

  private inspectPointerTarget = (target: Element | null, doc?: IDocument) => {
    if (!this.isEnabled || !this.supportsHoverLens) {
      return
    }
    if (this.isPointerOverLens || this.isLensElement(target)) {
      return
    }
    const image = target && isHtmlImageElement(target) ? target : target?.closest?.('img, image')
    if (!image || !isHtmlImageElement(image) || !isLensHtmlImage(image)) {
      return
    }
    const resolvedDoc = doc ?? this.renderer.getFirstVisibleDocument() ?? this.renderer.getDocuments()[0]
    if (!resolvedDoc) {
      this.scheduleHideLens()
      return
    }
    const descriptor = createHtmlImageDescriptor(resolvedDoc, image)
    if (!descriptor) {
      this.scheduleHideLens()
      return
    }
    this.showHoverLens(resolvedDoc, descriptor, image)
  }

  private hitTestLastPointer = () => {
    if (!this.lastPointer || !this.supportsHoverLens || !this.isEnabled) {
      return
    }
    if (this.isPointerOverLens) {
      return
    }
    const { clientX, clientY, view, doc } = this.lastPointer
    const target = view.document.elementFromPoint(clientX, clientY)
    this.inspectPointerTarget(target, doc)
  }

  private delayHitTestLastPointer = asyncDebounce(this.hitTestLastPointer, 50)

  private showHoverLens(doc: IDocument, descriptor: ImageDescriptor, element: Element) {
    const position = this.computeLensPosition(element)
    if (!position) {
      return
    }
    this.cancelHideLens()
    if (
      this.lensToolbar.root.classList.contains('is-visible') &&
      this.currentDescriptor?.id === descriptor.id
    ) {
      this.currentDoc = doc
      this.currentDescriptor = descriptor
      this.currentElement = element
      return
    }
    this.currentDoc = doc
    this.currentDescriptor = descriptor
    this.currentElement = element
    this.lensToolbar.closeMoreMenu()
    this.lensToolbar.root.classList.add('is-visible')
    setCssStyles(this.lensToolbar.root, {
      left: `${position.left}px`,
      top: `${position.top}px`,
    })
    void this.refreshCollectState(this.lensToolbar, descriptor)
  }

  private getImageDisplayRect(element: Element) {
    const displayWindow = this.surface.ownerDocument.defaultView
    if (displayWindow) {
      const normalized = normalizeBaseRectsInDisplayWindow(element, displayWindow)
      const first = normalized?.inSameWindow ? normalized.normalizedRects[0] : null
      if (first && first.width > 0 && first.height > 0) {
        return {
          left: first.left,
          top: first.top,
          right: first.left + first.width,
          bottom: first.top + first.height,
          width: first.width,
          height: first.height,
        }
      }
    }
    return toViewportRect(element)
  }

  private computeLensPosition(element: Element) {
    const rect = this.getImageDisplayRect(element)
    if (!rect.width || !rect.height) {
      return null
    }
    const surfaceRect = this.surface.getBoundingClientRect()
    return {
      left:
        rect.right -
        surfaceRect.left +
        this.surface.scrollLeft -
        LENS_TOOLBAR_WIDTH_PX -
        LENS_INSET_PX,
      top:
        rect.bottom -
        surfaceRect.top +
        this.surface.scrollTop -
        LENS_BUTTON_SIZE_PX -
        LENS_INSET_PX,
    }
  }

  private placeLensOnElement(toolbar: HTMLElement, element: Element) {
    const position = this.computeLensPosition(element)
    if (!position) {
      return false
    }
    setCssStyles(toolbar, {
      left: `${position.left}px`,
      top: `${position.top}px`,
    })
    return true
  }

  private placeToolbar(element: Element) {
    return this.placeLensOnElement(this.lensToolbar.root, element)
  }

  private cancelHideLens() {
    if (this.hideLensTimer) {
      window.clearTimeout(this.hideLensTimer)
      this.hideLensTimer = null
    }
  }

  private scheduleHideLens() {
    if (this.isPointerOverLens) {
      return
    }
    this.cancelHideLens()
    this.hideLensTimer = window.setTimeout(() => {
      this.hideLensTimer = null
      if (this.isPointerOverLens) {
        return
      }
      this.hideLensNow()
    }, HIDE_LENS_DELAY_MS)
  }

  private hideLensNow() {
    this.cancelHideLens()
    this.lensToolbar.closeMoreMenu()
    this.lensToolbar.root.classList.remove('is-visible')
    this.currentDoc = null
    this.currentDescriptor = null
    this.currentElement = null
  }

  private onImageElementsVisible = (_map: Map<IHtmlDocument, Element[]>) => {
    return
  }

  private renderMobileLenses(map: Map<IHtmlDocument, Element[]>) {
    this.mobileLensHost.replaceChildren()
    for (const [doc, elements] of map) {
      for (const element of elements) {
        if (!isLensHtmlImage(element)) {
          continue
        }
        const descriptor = createHtmlImageDescriptor(doc, element)
        if (!descriptor) {
          continue
        }
        const toolbar = this.createMobileToolbar(doc, descriptor)
        toolbar.dataset.imageId = descriptor.id
        if (!this.placeLensOnElement(toolbar, element)) {
          continue
        }
        toolbar.classList.add('is-visible')
        this.mobileLensHost.appendChild(toolbar)
      }
    }
  }

  private refreshMobileLensPositions() {
    const toolbars = this.mobileLensHost.querySelectorAll<HTMLElement>('[data-image-id]')
    if (toolbars.length === 0) return
    for (const toolbar of toolbars) {
      const imageId = toolbar.dataset.imageId
      if (!imageId) continue
      const descriptor = this.descriptorsById.get(imageId)
      if (!descriptor?.docUrl || !descriptor.tagName || descriptor.tagIndex == null) {
        continue
      }
      const doc = this.renderer.getDocument(descriptor.docUrl)
      const root = doc?.getContentContainer()?.ownerDocument ?? doc?.getContentContainer()
      if (!root) continue
      const element = root.getElementsByTagName(descriptor.tagName).item(descriptor.tagIndex)
      if (!element) continue
      if (!this.placeLensOnElement(toolbar, element)) {
        toolbar.classList.remove('is-visible')
        continue
      }
      toolbar.classList.add('is-visible')
    }
  }

  private createMobileToolbar(doc: IDocument, descriptor: ImageDescriptor) {
    const toolbar = createImageLensToolbar({
      fixed: false,
      labels: this.getLensLabels(),
      handlers: {
        onBrowse: () => {
          void this.openViewer(doc, descriptor)
        },
        onCollect: () => {
          void this.collectDescriptor(doc, descriptor, toolbar)
        },
        onDownload: () => {
          void this.exportImage(doc, descriptor, 'download', {
            downloadButton: toolbar.downloadButton,
            copyButton: toolbar.copyButton,
          })
        },
        onCopy: () => {
          void this.exportImage(doc, descriptor, 'copy', {
            downloadButton: toolbar.downloadButton,
            copyButton: toolbar.copyButton,
          })
        },
        onAskAi: () => {
          void this.askAiAboutDescriptor(doc, descriptor, undefined, toolbar)
        },
      },
    })
    void this.refreshCollectState(toolbar, descriptor)
    return toolbar.root
  }

  private async openCurrentImage() {
    if (!this.currentDoc || !this.currentDescriptor) {
      return
    }
    await this.openViewer(this.currentDoc, this.currentDescriptor)
  }

  private async runExportAction(action: ImageExportAction) {
    if (!this.currentDoc || !this.currentDescriptor) {
      return
    }
    await this.exportImage(this.currentDoc, this.currentDescriptor, action, {
      downloadButton: this.lensToolbar.downloadButton,
      copyButton: this.lensToolbar.copyButton,
    })
  }

  private async runCollectCurrent() {
    if (!this.currentDoc || !this.currentDescriptor) {
      return
    }
    await this.collectDescriptor(this.currentDoc, this.currentDescriptor, this.lensToolbar)
  }

  private refreshCollectState = async (
    toolbar: ImageLensToolbar,
    descriptor: ImageDescriptor,
  ) => {
    toolbar.applyCollectState(
      await this.collectedImage.isCollected(await this.readMarker(), descriptor.imageUrl, descriptor.docUrl),
    )
  }

  private resolveImageLookupRoot = async (doc: IDocument | undefined, includeVirtual: boolean) => {
    if (!doc) {
      return null
    }
    if (doc.getLoadStatus() === 'success') {
      const live = doc.getContentContainer()
      if (live) {
        return live.ownerDocument ?? live
      }
    }
    if (!includeVirtual) {
      return null
    }
    const virtual = await (doc as IHtmlDocument).getVirtualContentContainer()
    if (!virtual) {
      return null
    }
    return virtual.ownerDocument ?? virtual
  }

  private resolveImageElement = async (descriptor: ImageDescriptor, includeVirtual = false) => {
    if (this.currentElement && this.currentDescriptor?.id === descriptor.id) {
      return this.currentElement
    }
    if (!descriptor.docUrl || !descriptor.tagName || descriptor.tagIndex == null) {
      return null
    }
    const doc = this.renderer.getDocument(descriptor.docUrl)
    const root = await this.resolveImageLookupRoot(doc ?? undefined, includeVirtual)
    if (!root) {
      return null
    }
    return getElementByNameAndIndex(root, descriptor.tagName, descriptor.tagIndex)
  }

  private resolveImageBlob = async (descriptor: ImageDescriptor) => {
    const doc = descriptor.docUrl ? this.renderer.getDocument(descriptor.docUrl) : null
    try {
      const blob = await (doc ?? this.renderer).fileParser.getFile(
        this.getFileRequestUrl(descriptor),
        descriptor.docUrl,
        'blob',
      )
      if (blob instanceof Blob && blob.size > 0) {
        return blob
      }
    } catch {
      // Fall through to accessible URL.
    }
    const src = await this.resolveAccessibleUrl(descriptor)
    const response = await fetch(src)
    const blob = await response.blob()
    if (src.startsWith('blob:') && src !== descriptor.accessibleImageUrl && !checkIsBlobUrl(descriptor.imageUrl)) {
      URL.revokeObjectURL(src)
    }
    if (!blob.size) {
      throw new Error('Image not found')
    }
    return blob
  }

  private createImageRange = (element: Element) => {
    const range = element.ownerDocument.createRange()
    range.selectNode(element)
    return range
  }

  private collectHtmlImageContext = (doc: IDocument, element: Element) => {
    const contentRoot = doc.getContentContainer() ?? element.ownerDocument?.body
    if (!contentRoot) {
      return ''
    }
    const range = this.createImageRange(element)
    const nearbyText = clipNearbyText(
      contentRoot.textContent ?? '',
      getTextOffsetInElement(contentRoot, range.startContainer, range.startOffset),
      getTextOffsetInElement(contentRoot, range.endContainer, range.endOffset),
    )
    const caption = element.closest('figure')?.querySelector('figcaption')?.textContent ?? ''
    return composeImageAskContext({
      nearbyText,
      alt: element.getAttribute('alt') ?? '',
      caption,
    })
  }

  private askAiAboutDescriptor = async (
    doc: IDocument,
    descriptor: ImageDescriptor,
    element?: Element | null,
    toolbar?: ImageLensToolbar,
  ) => {
    if (this.busyAction) {
      return
    }
    this.busyAction = 'askAi'
    const button = toolbar?.askAiButton ?? this.lensToolbar.askAiButton
    toolbar?.closeMoreMenu()
    button.disabled = true
    try {
      const blob = await this.resolveImageBlob(descriptor)
      if (!this.chatImage) {
        return
      }
      const prepared = await prepareChatImageFromBlob(this.chatImage, blob, 'image')
      let imageContext = ''
      try {
        const resolved = element ?? (await this.resolveImageElement(descriptor, true))
        if (resolved) {
          imageContext = this.collectHtmlImageContext(doc, resolved)
        }
      } catch {
        imageContext = ''
      }
      if (this.imageViewer?.isOpen()) {
        this.imageViewer.close()
      }
      this.hideLensNow()
      const citation = createImageCitation({
        simpleId: getSimpleId(this.reader),
        resourceTitle: this.reader.context?.getTitle?.() ?? '',
        url: descriptor.docUrl,
        tagName: descriptor.tagName,
        tagIndex: descriptor.tagIndex,
      })
      this.askAiImage?.request(this.reader, {
        images: [prepared.dataUrl],
        imageContext: imageContext || undefined,
        ...(citation ? { citation } : {}),
      })
    } catch {
      const template = this.reader.locale.getText(
        'html_image_error',
        'Image action failed: {message}',
      )
      this.reader.notifier.error(
        template.replace('{message}', this.reader.locale.getText('reader.askAi', 'Ask AI')),
      )
    } finally {
      this.busyAction = null
      button.disabled = false
    }
  }

  private async collectDescriptor(
    _doc: IDocument,
    descriptor: ImageDescriptor,
    toolbar?: ImageLensToolbar,
  ) {
    if (this.busyAction) {
      return
    }
    this.busyAction = 'collect'
    if (toolbar) {
      toolbar.collectButton.disabled = true
    }
    try {
      const element = await this.resolveImageElement(descriptor, true)
      if (!element) {
        throw new Error('Image not found')
      }
      const blob = await this.resolveImageBlob(descriptor)
      const target = this.createImageRange(element)
      const rangeRoot = element.ownerDocument?.body ?? element
      const contentRange =
        rangeToReflowableContentRange(target, rangeRoot, {
          preferIndexedAnchors: true,
          ignoreMtDescendants: true,
        }) ?? undefined
      const marker = await this.readMarker()
      if (!marker) {
        throw new Error('Marker is not ready')
      }
      const result = await this.collectedImage.toggle(marker, {
        imageUrl: descriptor.imageUrl,
        docUrl: descriptor.docUrl,
        blob,
        target,
        contentRange,
        text: element.getAttribute('alt')?.trim() || '',
        nameHint: descriptor.imageUrl,
      })
      toolbar?.applyCollectState(result.collected)
      this.reader.notifier.success(
        result.collected
          ? this.reader.locale.getText('html_image_collected', 'Image collected')
          : this.reader.locale.getText('html_image_uncollected', 'Collected image removed'),
      )
    } catch {
      const template = this.reader.locale.getText(
        'html_image_error',
        'Image action failed: {message}',
      )
      this.reader.notifier.error(
        template.replace(
          '{message}',
          this.reader.locale.getText('html_image_menu_collect', 'Collect image'),
        ),
      )
    } finally {
      this.busyAction = null
      if (toolbar) {
        toolbar.collectButton.disabled = false
      }
    }
  }

  private resolveAccessibleUrl = async (descriptor: ImageDescriptor) => {
    if (descriptor.accessibleImageUrl && isReadyImageUrl(descriptor.accessibleImageUrl)) {
      return descriptor.accessibleImageUrl
    }
    const imageUrl = descriptor.imageUrl
    if (isReadyImageUrl(imageUrl)) {
      return imageUrl
    }
    const doc = descriptor.docUrl ? this.renderer.getDocument(descriptor.docUrl) : null
    const blob = await (doc ?? this.renderer).fileParser.getFile(
      imageUrl,
      descriptor.docUrl,
      'blob',
    )
    if (!blob || blob.size <= 0) {
      throw new Error('Image not found')
    }
    return URL.createObjectURL(blob)
  }

  private async exportImage(
    _doc: IDocument,
    descriptor: ImageDescriptor,
    action: ImageExportAction,
    buttons: {
      downloadButton: HTMLButtonElement
      copyButton: HTMLButtonElement
    },
  ) {
    if (this.busyAction) {
      return
    }
    this.busyAction = action
    buttons.downloadButton.disabled = true
    buttons.copyButton.disabled = true
    try {
      const src = await this.resolveAccessibleUrl(descriptor)
      if (action === 'download') {
        const response = await fetch(src)
        const blob = await response.blob()
        const fileName = descriptor.imageUrl.split('/').pop() || 'image'
        await this.saveImage.saveExportedImage(fileName, blob)
      } else {
        await this.saveImage.copyExportedImage(src)
        this.reader.notifier.success(this.reader.locale.getText('html_image_copied', 'Image copied'))
      }
      if (src.startsWith('blob:') && src !== descriptor.accessibleImageUrl && !checkIsBlobUrl(descriptor.imageUrl)) {
        URL.revokeObjectURL(src)
      }
    } catch {
      if (action === 'download') {
        this.reader.notifier.error(this.reader.locale.getText('reader.fileSaveFailed', 'Could not save.'))
      } else {
        const template = this.reader.locale.getText(
          'html_image_error',
          'Image action failed: {message}',
        )
        this.reader.notifier.error(template.replace('{message}', action))
      }
    } finally {
      this.busyAction = null
      buttons.downloadButton.disabled = false
      buttons.copyButton.disabled = false
    }
  }

  private rememberDescriptors = (descriptors: ImageDescriptor[]) => {
    for (const descriptor of descriptors) {
      this.descriptorsById.set(descriptor.id, descriptor)
    }
  }

  private refreshCollectedViewerIds = async (descriptors: ImageDescriptor[]) => {
    this.collectedViewerIds.clear()
    await Promise.all(
      descriptors.map(async (descriptor) => {
        if (await this.collectedImage.isCollected(await this.readMarker(), descriptor.imageUrl, descriptor.docUrl)) {
          this.collectedViewerIds.add(descriptor.id)
        }
      }),
    )
  }

  private forgetTransientAccessibleUrls = () => {
    for (const cached of this.descriptorsById.values()) {
      if (cached.accessibleImageUrl?.startsWith('blob:')) {
        cached.accessibleImageUrl = undefined
      }
    }
  }

  private getPersistentImageUrl = (descriptor: ImageDescriptor) => {
    if (descriptor.imageUrl && isReadyImageUrl(descriptor.imageUrl) && !descriptor.imageUrl.startsWith('blob:')) {
      return descriptor.imageUrl
    }
    return undefined
  }

  private getFileRequestUrl = (descriptor: ImageDescriptor) => {
    if (descriptor.imageUrl && !descriptor.imageUrl.startsWith('blob:') && !isHtmlPlaceholderImageUrl(descriptor.imageUrl)) {
      return descriptor.imageUrl
    }
    const doc = descriptor.docUrl ? this.renderer.getDocument(descriptor.docUrl) : null
    const root = doc?.getContentContainer()?.ownerDocument ?? doc?.getContentContainer()
    if (!root || !descriptor.tagName || descriptor.tagIndex == null) {
      return descriptor.imageUrl
    }
    const element = root.getElementsByTagName(descriptor.tagName).item(descriptor.tagIndex)
    const dataSrc = element?.getAttribute('data-src')
    if (dataSrc && !dataSrc.startsWith('blob:') && !isHtmlPlaceholderImageUrl(dataSrc)) {
      return dataSrc
    }
    return descriptor.imageUrl
  }

  private toViewerItem = (
    descriptor: ImageDescriptor,
    sortKey?: ImageViewerItem['sortKey'],
  ): ImageViewerItem => {
    const accessible = descriptor.accessibleImageUrl
    const canReuse =
      !!accessible && isReadyImageUrl(accessible) && !accessible.startsWith('blob:')
    return {
      id: descriptor.id,
      src: canReuse ? accessible : undefined,
      width: descriptor.width,
      height: descriptor.height,
      fileName: descriptor.imageUrl,
      sortKey,
    }
  }

  private viewerItemsForDocument = (descriptors: ImageDescriptor[], docUrl?: string) => {
    const documents = this.renderer.getDocuments()
    const found = docUrl ? documents.findIndex((doc) => doc.url === docUrl) : -1
    const docIndex = found >= 0 ? found : documents.length
    return descriptors.map((descriptor, index) => this.toViewerItem(descriptor, [docIndex, index]))
  }

  private isLiveImageReady = (element: Element) => {
    const accessible = getHtmlImageAccessibleUrl(element)
    if (isHtmlPlaceholderImageUrl(accessible)) {
      return false
    }
    if (isReadyImageUrl(accessible)) {
      return true
    }
    return element instanceof HTMLImageElement && element.complete && element.naturalWidth > 1
  }

  private waitForLiveImage = async (descriptor: ImageDescriptor, timeoutMs = 3000) => {
    const started = Date.now()
    let element = await this.resolveImageElement(descriptor)
    if (element && this.isLiveImageReady(element)) {
      return element
    }
    while (Date.now() - started < timeoutMs) {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 50))
      element = await this.resolveImageElement(descriptor)
      if (element && this.isLiveImageReady(element)) {
        return element
      }
    }
    return element
  }

  private locateDescriptor = async (item: ImageViewerItem, _index: number) => {
    const descriptor = this.descriptorsById.get(item.id)
    if (!descriptor?.docUrl || !descriptor.tagName) {
      return
    }
    const location = new FileLocation(descriptor.docUrl)
    location.tagName = descriptor.tagName
    location.tagIndex = descriptor.tagIndex
    location.offsetTop = 10
    location.precise = true
    if (this.openedImageId && item.id !== this.openedImageId) {
      location.storeCurrent = true
      location.from = 'internal-link'
    }
    this.reader.context.currentLocation = location
    await this.renderer.navigator.goto(location)
    if (await this.waitForLiveImage(descriptor)) {
      await this.renderer.navigator.goto(location)
    }
  }

  private prepareViewerItem = async (item: ImageViewerItem) => {
    const descriptor = this.descriptorsById.get(item.id)
    if (!descriptor) {
      throw new Error('Image not found')
    }
    const element = await this.resolveImageElement(descriptor)
    const liveSize = element ? getHtmlImageSize(element) : { width: 0, height: 0 }
    const liveAccessibleUrl =
      element && this.isLiveImageReady(element) ? getHtmlImageAccessibleUrl(element) : undefined
    const doc = descriptor.docUrl ? this.renderer.getDocument(descriptor.docUrl) : null
    const prepared = await prepareViewerImageSource({
      reusableSrc: item.src,
      liveAccessibleUrl,
      fallbackWidth: item.width ?? descriptor.width ?? liveSize.width,
      fallbackHeight: item.height ?? descriptor.height ?? liveSize.height,
      persistentUrl: this.getPersistentImageUrl(descriptor),
      fileRequestUrl: this.getFileRequestUrl(descriptor),
      getFile: (url) => (doc ?? this.renderer).fileParser.getFile(url, descriptor.docUrl, 'blob'),
      probeSize: this.probeImageSize,
    })
    descriptor.accessibleImageUrl = prepared.src
    descriptor.width = prepared.width
    descriptor.height = prepared.height
    item.src = prepared.src
    item.width = prepared.width
    item.height = prepared.height
    return prepared
  }

  private async ensureViewer() {
    if (this.imageViewer) {
      return this.imageViewer
    }
    const locale = this.reader.locale
    const pushHistoryState = this.history?.pushHistoryState
    const historyBack = this.history?.historyBack
    this.imageViewer = new ImageViewer(
      document.body,
      {
        texts: {
          copy: locale.getText('html_image_copy', 'Copy image'),
          download: locale.getText('html_image_download', 'Download image'),
          share: locale.getText('html_image_share', 'Share'),
          rotate: locale.getText('html_image_rotate', 'Rotate'),
          close: locale.getText('html_image_close', 'Close'),
          locate: locale.getText('html_image_locate', 'Go to image location'),
          loading: locale.getText('html_image_loading', 'Loading...'),
          copied: locale.getText('html_image_copied', 'Image copied'),
          downloaded: locale.getText('html_image_downloaded', 'Image downloaded'),
          more: locale.getText('html_image_more', 'More'),
          hideToolbar: locale.getText('html_image_hide_toolbar', 'Hide toolbar'),
          error: locale.getText('html_image_error', 'Image action failed: {message}'),
          saveFailed: locale.getText('reader.fileSaveFailed', 'Could not save.'),
        },
        downloadFile: this.saveImage.saveExportedImage,
        notifier: this.reader.notifier,
        prepare: (item) => this.prepareViewerItem(item),
        onLocate: (item, index) => this.locateDescriptor(item, index),
        canLocate: (item) => {
          const descriptor = this.descriptorsById.get(item.id)
          return !!descriptor?.docUrl && !!descriptor.tagName
        },
        extraActions: [
          {
            id: 'ask-ai',
            title: locale.getText('reader.askAi', 'Ask AI'),
            icon: IMAGE_ICONS.askAi,
            onClick: async (item) => {
              const descriptor = this.descriptorsById.get(item.id)
              const doc = descriptor?.docUrl
                ? this.renderer.getDocument(descriptor.docUrl)
                : this.renderer.getFirstVisibleDocument()
              if (!descriptor || !doc) {
                return
              }
              await this.askAiAboutDescriptor(doc, descriptor)
            },
          },
          {
            id: 'collect',
            title: locale.getText('html_image_menu_collect', 'Collect image'),
            icon: IMAGE_ICONS.collect,
            getTitle: (item) => {
              const descriptor = this.descriptorsById.get(item.id)
              return descriptor && this.collectedViewerIds.has(descriptor.id)
                ? locale.getText('html_image_menu_uncollect', 'Remove collected image')
                : locale.getText('html_image_menu_collect', 'Collect image')
            },
            getIcon: (item) => {
              const descriptor = this.descriptorsById.get(item.id)
              return descriptor && this.collectedViewerIds.has(descriptor.id)
                ? IMAGE_ICONS.collectFilled
                : IMAGE_ICONS.collect
            },
            onClick: async (item) => {
              const descriptor = this.descriptorsById.get(item.id)
              const doc = descriptor?.docUrl
                ? this.renderer.getDocument(descriptor.docUrl)
                : this.renderer.getFirstVisibleDocument()
              if (!descriptor || !doc) {
                return
              }
              await this.collectDescriptor(doc, descriptor)
              if (await this.collectedImage.isCollected(await this.readMarker(), descriptor.imageUrl, descriptor.docUrl)) {
                this.collectedViewerIds.add(descriptor.id)
              } else {
                this.collectedViewerIds.delete(descriptor.id)
              }
            },
          },
        ],
        onClose: () => {
          if (this.loadImagesOptions) {
            this.loadImagesOptions.aborted = () => true
          }
          this.forgetTransientAccessibleUrls()
        },
        onRevokeSrc: (src) => {
          for (const cached of this.descriptorsById.values()) {
            if (cached.accessibleImageUrl === src) {
              cached.accessibleImageUrl = undefined
            }
          }
        },
      },
      this.saveImage,
      {
        fullscreen: true,
        isPlaceholderSrc: isHtmlPlaceholderImageUrl,
        zIndex: 10000,
        preloadRadius: document.documentElement.classList.contains('is-mobile') ? 1 : 3,
        awaitNeighborsBeforeOpen: false,
        historyBridge:
          pushHistoryState && historyBack
            ? {
                shouldTrack: () => true,
                pushState: pushHistoryState,
                back: historyBack,
              }
            : undefined,
      },
      this.share,
      this.chrome,
    )
    return this.imageViewer
  }

  private async openViewer(doc: IDocument, descriptor: ImageDescriptor) {
    this.lensToolbar.browseButton.classList.add('is-loading')
    try {
      const htmlDoc = doc as IHtmlDocument
      const currentDocImages = await collectHtmlDocImages(
        htmlDoc,
        { minWidth: 0, minHeight: 0 },
        this.probeImageSize,
      )
      const descriptors = currentDocImages.some((item) => item.id === descriptor.id)
        ? currentDocImages
        : [descriptor, ...currentDocImages]
      this.rememberDescriptors(descriptors)
      await this.refreshCollectedViewerIds(descriptors)
      const items = this.viewerItemsForDocument(descriptors, htmlDoc.url)
      const viewer = await this.ensureViewer()
      const startIndex = Math.max(0, items.findIndex((item) => item.id === descriptor.id))
      this.openedImageId = descriptor.id
      const action = new ImageActionDescriptor()
      action.doc = doc
      action.imageUrl = descriptor.imageUrl
      action.imageDescriptors = descriptors
      action.from = 'direct'
      this.reader.events.emit(EventNames.ImageClicked, action)
      await viewer.show(items, startIndex)
      this.loadImagesOptions = new ExtractImageOptions()
      this.loadImagesOptions.minWidth = 0
      this.loadImagesOptions.minHeight = 0
      void collectHtmlRendererImages(
        this.renderer,
        this.loadImagesOptions,
        (_url, images) => {
          this.rememberDescriptors(images)
          viewer.appendItems(this.viewerItemsForDocument(images, _url))
        },
        this.probeImageSize,
      )
    } finally {
      this.lensToolbar.browseButton.classList.remove('is-loading')
    }
  }

  private readMarker = async (): Promise<IMarker | undefined> => this.markerLookup?.get(this.reader)

  async dispose(): Promise<void> {
    this.unbindEvents()
    this.cancelHideLens()
    this.hideLensNow()
    this.mobileLensHost.remove()
    this.lensToolbar.root.remove()
    if (this.loadImagesOptions) {
      this.loadImagesOptions.aborted = () => true
    }
    await this.imageViewer?.dispose()
    this.imageViewer = null
  }
}
