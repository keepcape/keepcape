import {
  asyncDebounce,
  EventNames,
  ExtractImageOptions,
  FileLocation,
  ImageActionDescriptor,
  type ImageDescriptor,
  type IDisposable,
  type Reader,
} from '@foxycape/core/kernal'
import { getFileName } from '@foxycape/core/kernal/common/path'
import { compareTagName } from '@foxycape/core/kernal/html/finder'
import {
  createBlobUrl,
  getBlob,
  getImageSize,
} from '@foxycape/core/kernal/html/image'
import { injectCssContent, existsElement } from '@foxycape/core/kernal/html/injector'
import { parseNumber } from '@foxycape/core/kernal/common/number'
import type { IPdfDocument } from '@foxycape/core/mediaTypes/pdf/renderer/IPdfDocument'
import type * as pdfjsLib from '@foxycape/core/pdfjs/legacy/build/pdf.mjs'
import type { FixedContentRange } from '@foxycape/core/kernal/ContentRange'
import {
  ImageViewer,
  type ImageViewerChromeSource,
  type ImageViewerItem,
  type ImageViewerShare,
} from '@/image/viewer'
import { IMAGE_ICONS } from '@/image/imageIcons'
import {
  isImageCollected,
  toggleCollectedImage,
} from '@/image/collectedImage'
import { useMobileHistoryStack } from '@/composables'
import {
  createImageLensToolbar,
  HIDE_LENS_DELAY_MS,
  LENS_BUTTON_SIZE_PX,
  LENS_INSET_PX,
  LENS_TOOLBAR_WIDTH_PX,
  type ImageLensToolbar,
} from '@/image/toolbar'
import { createEl, setCssStyles } from '@/image/dom'
import { copyExportedImage, saveExportedImage } from '@/image/saveImage'
import { collectNearbyPdfText, mapPdfTextItem } from '@/image/askAi/imageAskContext'
import { requestAskAiAboutImage } from '@/image/askAi/askAiImage'
import { createImageCitation } from '@/ai/chat'
import { prepareChatImageFromBlob } from '@/ai/chat/prepareChatImages'
import { getSimpleId } from '@/mediaTypes/relatedId'
import { getFlipOnlyMatrix } from '@/image/matrix'
import lensCss from '@/image/toolbar/lens.css?raw'
import { asAugmentedCanvasContext } from '../canvasContextHooks'
import { type CustomPdfOptions, isHandheldPdfDevice, isPdfImagePreviewEnabled } from '../CustomPdfOptions'
import { createDiv } from '../dom'
import type { CustomPdfRenderer } from '../CustomPdfRenderer'
import { PdfImageDetector } from './PdfImageDetector'
import { PDF_PREVIEW_MAX_EDGE, PdfImageExtractor } from './PdfImageExtractor'
import {
  canvasCssScale,
  isPdfDetailPageView,
  shouldPreviewPdfImage,
  toCssImageBox,
} from './pdfInternalImageUtils'
import { handleOnlyImages } from './pdfImageHandler'

type ImageExportAction = 'download' | 'copy' | 'collect' | 'askAi'

const IMAGE_PAGE_RADIUS = 2

type PdfPageWithView = {
  view?: number[]
}

type PdfPageViewLike = {
  canvas?: HTMLCanvasElement
  rotation?: number
  pdfPage?: PdfPageWithView
}

type PdfPageRenderView = PdfPageViewLike & {
  id: number
  renderingId?: string
  pdfPage: PdfPageWithView
}

/**
 * Wires page-render image hooks, hover/mobile lens UI, and PhotoSwipe preview.
 */
export class PdfInternalImageController implements IDisposable {
  private readonly detector: PdfImageDetector
  private readonly extractor: PdfImageExtractor
  private readonly surface: HTMLElement
  private readonly lensToolbar: ImageLensToolbar
  private readonly mobileLensHost: HTMLElement
  private imageViewer: ImageViewer | null = null
  private hideLensTimer: number | null = null
  private isPointerOverLens = false
  private currentDoc: IPdfDocument | null = null
  private currentDescriptor: ImageDescriptor | null = null
  private busyAction: ImageExportAction | null = null
  private paused = false
  private readonly descriptorsById = new Map<string, ImageDescriptor>()
  private readonly collectedViewerIds = new Set<string>()
  private openedImageId = ''
  private openedImageLoadFailed = false
  private imageWindowToken = 0
  private imageWindowTask: Promise<void> = Promise.resolve()
  private readonly scannedImagePages = new Set<number>()
  private loadImagesOptions: ExtractImageOptions | null = null
  private imageOpenTask: Promise<void> | null = null
  private imageOpenKey = ''
  private imageLoadingChip: HTMLElement | null = null
  private imageLoadingSerial = 0
  private readonly supportsHoverLens =
    typeof window !== 'undefined' &&
    window.matchMedia('(hover: hover) and (pointer: fine)').matches
  private readonly cssId = 'keepcape-image-lens-css'

  constructor(
    private readonly renderer: CustomPdfRenderer,
    private readonly options: CustomPdfOptions,
    private readonly reader: Reader,
    private readonly share?: ImageViewerShare,
    private readonly chrome?: ImageViewerChromeSource,
  ) {
    this.extractor = new PdfImageExtractor({
      get numberOfPages() {
        return renderer.numberOfPages
      },
      getPage: async (pageNumber): Promise<pdfjsLib.PDFPageProxy | null> => {
        const pageView = renderer.getPageView(pageNumber)
        const pdfPage: unknown = pageView?.pdfPage
        if (pdfPage && typeof pdfPage === 'object') {
          return pdfPage as pdfjsLib.PDFPageProxy
        }
        // Fallback when the page view was recycled but the document is still open.
        const pdfDocument = renderer.getPdfDocument?.()
        if (!pdfDocument || pageNumber < 1 || pageNumber > pdfDocument.numPages) {
          return null
        }
        try {
          return await pdfDocument.getPage(pageNumber)
        } catch {
          return null
        }
      },
      logger: reader.loggerFactory?.getLogger?.('PdfImageExtractor'),
    })
    this.detector = new PdfImageDetector(renderer, options)
    this.surface = renderer.getRendererContainer()

    this.lensToolbar = this.createHoverToolbar()
    this.mobileLensHost = createDiv({ cls: 'keepcape-image-mobile-lenses' })
    this.imageLoadingChip = this.createImageLoadingChip()
    this.surface.appendChild(this.lensToolbar.root)
    this.surface.appendChild(this.mobileLensHost)
    this.surface.appendChild(this.imageLoadingChip)

    this.injectLensStyles()
    this.bindEvents()
    this.applyLocaleLabels()
  }

  tryOpenFromEvent = async (event: MouseEvent, doc?: IPdfDocument): Promise<boolean> => {
    if (this.paused || !isPdfImagePreviewEnabled(this.options)) {
      return false
    }
    const resolved = this.resolveDocFromEvent(event, doc)
    if (!resolved) {
      return false
    }
    const offset = this.resolvePointerOffset(event, resolved)
    if (!offset) {
      return false
    }
    const imageDescriptor = await this.detector.findImageDescriptor(
      offset.offsetX,
      offset.offsetY,
      resolved,
    )
    if (!imageDescriptor) {
      return false
    }
    await this.openViewer(resolved, imageDescriptor)
    return true
  }

  getImageExtractor() {
    return this.extractor
  }

  clearPageImageHits = (pageNumber: number) => {
    this.detector.clearPage(pageNumber)
  }

  addPageImageHit = (pageNumber: number, descriptor: ImageDescriptor) => {
    this.detector.add(pageNumber, descriptor)
  }

  /** Hide hover/mobile lenses when image preview is turned off at runtime. */
  clearPreviewUi = () => {
    this.hideLensNow()
    this.mobileLensHost.replaceChildren()
  }

  private injectLensStyles() {
    if (!existsElement(document.head, this.cssId) && lensCss) {
      injectCssContent(document.head, String(lensCss), false, this.cssId)
    }
  }

  private getLensLabels() {
    const locale = this.reader.locale
    return {
      browse: locale.getText('pdf_image_browse', 'View image'),
      more: locale.getText('pdf_image_more', 'More'),
      collect: locale.getText('pdf_image_menu_collect', 'Collect image'),
      uncollect: locale.getText('pdf_image_menu_uncollect', 'Remove collected image'),
      download: locale.getText('pdf_image_menu_download', 'Download image'),
      copy: locale.getText('pdf_image_menu_copy', 'Copy image'),
      askAi: locale.getText('reader.askAi', 'Ask AI'),
    }
  }

  private applyLocaleLabels() {
    this.lensToolbar.applyLabels(this.getLensLabels())
  }

  private createHoverToolbar() {
    return createImageLensToolbar({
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
          if (!doc || !descriptor) {
            return
          }
          void this.askAiAboutDescriptor(doc, descriptor, this.lensToolbar)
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

  private closeMoreMenu() {
    this.lensToolbar.closeMoreMenu()
  }

  setPaused = (paused: boolean) => {
    this.paused = paused
    if (paused) {
      this.hideLensNow()
      this.mobileLensHost.hidden = true
      return
    }
    this.mobileLensHost.hidden = false
  }

  private bindEvents() {
    const events = this.reader.events
    events.on(EventNames.PdfPageRender, this.onPdfPageRender)
    events.on(EventNames.PdfPageRendered, this.onPdfPageRendered)
    events.on(EventNames.DocumentMouseMove, this.checkContainsImage)
    events.on(EventNames.DocumentMouseEnter, this.checkContainsImage)
    events.on(EventNames.Pointermove, this.checkContainsImage)
    events.on(EventNames.ReaderOriginalScroll, this.delayCheckContainsImage)
    events.on(EventNames.DocumentMouseLeave, this.onMouseLeave)
    events.on(EventNames.PdfScaleChanging, this.onScaleChanging)
    this.surface.addEventListener('mousemove', this.onSurfaceMouseMove)
    this.surface.addEventListener('mouseleave', this.onSurfaceMouseLeave)
  }

  private unbindEvents() {
    const events = this.reader.events
    events.off(EventNames.PdfPageRender, this.onPdfPageRender)
    events.off(EventNames.PdfPageRendered, this.onPdfPageRendered)
    events.off(EventNames.DocumentMouseMove, this.checkContainsImage)
    events.off(EventNames.DocumentMouseEnter, this.checkContainsImage)
    events.off(EventNames.Pointermove, this.checkContainsImage)
    events.off(EventNames.ReaderOriginalScroll, this.delayCheckContainsImage)
    events.off(EventNames.DocumentMouseLeave, this.onMouseLeave)
    events.off(EventNames.PdfScaleChanging, this.onScaleChanging)
    this.surface.removeEventListener('mousemove', this.onSurfaceMouseMove)
    this.surface.removeEventListener('mouseleave', this.onSurfaceMouseLeave)
  }

  private onSurfaceMouseMove = (e: MouseEvent) => {
    this.checkContainsImage(e)
  }

  private onSurfaceMouseLeave = () => {
    this.scheduleHideLens()
  }

  private onScaleChanging = () => {
    this.hideLensNow()
    this.mobileLensHost.replaceChildren()
  }

  private onPdfPageRender = (pageView: PdfPageRenderView) => {
    void this.handlePdfPageRender(pageView)
  }

  private handlePdfPageRender = async (pageView: PdfPageRenderView) => {
    if (!isPdfImagePreviewEnabled(this.options) || !pageView?.canvas) {
      return
    }
    // Detail canvas coordinates are a local viewport and must not replace page hit boxes.
    if (isPdfDetailPageView(pageView)) {
      return
    }
    const rawContext = pageView.canvas.getContext('2d')
    if (!rawContext) {
      return
    }
    const canvasContext = asAugmentedCanvasContext(rawContext)
    canvasContext.imageDescriptors = null
    this.detector.clearPage(pageView.id)
    // Theme remapper may already own drawImage; otherwise install the image hook here.
    if (canvasContext.originalDrawImage) {
      return
    }
    canvasContext.page = pageView.id
    handleOnlyImages(canvasContext, pageView.pdfPage.view?.[2] ?? 0, pageView.pdfPage.view?.[3] ?? 0, {
      pageView,
      handleDrawImage: true,
      imageMinWidth: this.options.imageMinWidth,
      imageMinHeight: this.options.imageMinHeight,
      imageCallback: (imageDescriptor) => {
        this.extractor.setPageImageDescriptor(pageView.id, imageDescriptor)
        this.detector.add(pageView.id, imageDescriptor)
      },
    })
  }

  private onPdfPageRendered = (payload: {
    pageView: { canvas?: HTMLCanvasElement; id: number; width: number; height: number }
    pageNumber: number
  }) => {
    void this.handlePdfPageRendered(payload)
  }

  private handlePdfPageRendered = async (_payload: {
    pageView: { canvas?: HTMLCanvasElement; id: number; width: number; height: number }
    pageNumber: number
  }) => {
    return
  }

  private renderMobileLenses(
    doc: IPdfDocument,
    descriptors: ImageDescriptor[],
    pageView: { width: number; height: number },
  ) {
    this.mobileLensHost
      .querySelectorAll(`[data-page="${doc.pageNumber}"]`)
      .forEach((el) => el.remove())

    const canvas = this.renderer.getPageView(doc.pageNumber)?.canvas
    for (const descriptor of descriptors) {
      if (
        !canvas ||
        !shouldPreviewPdfImage(this.options, descriptor, pageView.width, pageView.height, canvas)
      ) {
        continue
      }
      const position = this.computeLensPosition(doc, descriptor)
      if (!position) {
        continue
      }

      const toolbar = this.createMobileToolbar(doc, descriptor)
      setCssStyles(toolbar, {
        left: `${position.left}px`,
        top: `${position.top}px`,
      })
      toolbar.classList.add('is-visible')
      toolbar.dataset.page = String(doc.pageNumber)
      this.mobileLensHost.appendChild(toolbar)
    }
  }

  private createMobileToolbar(doc: IPdfDocument, descriptor: ImageDescriptor) {
    const toolbar = createImageLensToolbar({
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
          void this.askAiAboutDescriptor(doc, descriptor, toolbar)
        },
      },
    })
    void this.refreshCollectState(toolbar, descriptor)
    return toolbar.root
  }

  private resolvePointerOffset = (e: MouseEvent, doc: IPdfDocument) => {
    const pageView = this.renderer.getPageView(doc.pageNumber)
    const canvas = pageView?.canvas
    if (!canvas) {
      return null
    }
    const target = e.target as Element
    if (compareTagName(target?.tagName, 'CANVAS') && target === canvas) {
      return { offsetX: e.offsetX, offsetY: e.offsetY }
    }
    const rect = canvas.getBoundingClientRect()
    return {
      offsetX: e.clientX - rect.left,
      offsetY: e.clientY - rect.top,
    }
  }

  private resolveDocFromEvent = (e: Event, doc?: IPdfDocument): IPdfDocument | null => {
    if (doc) {
      return doc
    }
    const target = e.target as Element
    const pageContainer = target?.closest?.('.page')
    if (!pageContainer) {
      return null
    }
    const pageNumber = parseNumber(
      pageContainer.getAttribute('data-page-number') ?? '',
      0,
      'parseInt',
    )
    if (!pageNumber) {
      return null
    }
    return this.renderer.getDocument((pageNumber - 1).toString())
  }

  private toMouseEvent = (payload: unknown): MouseEvent | null => {
    if (payload instanceof MouseEvent) {
      return payload
    }
    if (
      payload &&
      typeof payload === 'object' &&
      'e' in payload &&
      (payload as { e: unknown }).e instanceof MouseEvent
    ) {
      return (payload as { e: MouseEvent }).e
    }
    return null
  }

  private checkContainsImage = (payload: unknown, doc?: IPdfDocument) => {
    const event = this.toMouseEvent(payload)
    if (!event) {
      return
    }
    void this.checkContainsImageAsync(event, doc)
  }

  private checkContainsImageAsync = async (e: MouseEvent, doc?: IPdfDocument) => {
    if (this.paused || !isPdfImagePreviewEnabled(this.options) || !this.supportsHoverLens) {
      return
    }
    // Keep toolbar visible while interacting with it (incl. popup menu).
    if (this.isPointerOverLens) {
      return
    }
    const resolved = this.resolveDocFromEvent(e, doc)
    if (!resolved) {
      this.scheduleHideLens()
      return
    }
    const offset = this.resolvePointerOffset(e, resolved)
    if (!offset) {
      this.scheduleHideLens()
      return
    }
    const imageDescriptor = await this.detector.findImageDescriptor(
      offset.offsetX,
      offset.offsetY,
      resolved,
    )
    if (!imageDescriptor) {
      this.scheduleHideLens()
      return
    }
    this.showHoverLens(resolved, imageDescriptor)
  }

  private delayCheckContainsImageAsync = asyncDebounce(this.checkContainsImageAsync, 50)

  private delayCheckContainsImage = (payload: unknown, doc?: IPdfDocument) => {
    const event = this.toMouseEvent(payload)
    if (!event) {
      return
    }
    void this.delayCheckContainsImageAsync(event, doc)
  }

  private onMouseLeave = (e: MouseEvent, doc: IPdfDocument) => {
    if (!isPdfImagePreviewEnabled(this.options)) {
      return
    }
    const pageContainer = doc?.getContentContainer?.()
    if (!pageContainer || (e.target as Element) !== pageContainer) {
      return
    }
    this.scheduleHideLens()
  }

  private imageFrameInSurface(doc: IPdfDocument, imageDescriptor: ImageDescriptor) {
    // Image x/y/scaled* are in canvas backing-store pixels; place UI in surface
    // content coordinates (surface is the scroll container).
    const pageView = this.renderer.getPageView(doc.pageNumber)
    const canvas = pageView?.canvas
    if (!canvas) {
      return null
    }
    const { scaleX, scaleY } = canvasCssScale(canvas)
    const changeOrientation = ((pageView.rotation ?? 0) % 180) !== 0
    const box = toCssImageBox(
      imageDescriptor.x ?? 0,
      imageDescriptor.y ?? 0,
      imageDescriptor.scaledWidth ?? 0,
      imageDescriptor.scaledHeight ?? 0,
      scaleX,
      scaleY,
    )
    const canvasRect = canvas.getBoundingClientRect()
    const surfaceRect = this.surface.getBoundingClientRect()
    const originX = canvasRect.left - surfaceRect.left + this.surface.scrollLeft
    const originY = canvasRect.top - surfaceRect.top + this.surface.scrollTop
    return {
      left: originX + box.x,
      top: originY + box.y,
      width: changeOrientation ? box.height : box.width,
      height: changeOrientation ? box.width : box.height,
    }
  }

  private computeLensPosition(doc: IPdfDocument, imageDescriptor: ImageDescriptor) {
    const frame = this.imageFrameInSurface(doc, imageDescriptor)
    if (!frame) {
      return null
    }
    return {
      left: frame.left + frame.width - LENS_TOOLBAR_WIDTH_PX - LENS_INSET_PX,
      top: frame.top + frame.height - LENS_BUTTON_SIZE_PX - LENS_INSET_PX,
    }
  }

  private showHoverLens(doc: IPdfDocument, descriptor: ImageDescriptor) {
    const position = this.computeLensPosition(doc, descriptor)
    if (!position) {
      return
    }
    this.cancelHideLens()
    // Keep a stable corner while hovering the same image (avoid subpixel jitter).
    if (
      this.lensToolbar.root.classList.contains('is-visible') &&
      this.currentDescriptor?.id === descriptor.id
    ) {
      this.currentDoc = doc
      this.currentDescriptor = descriptor
      return
    }
    this.currentDoc = doc
    this.currentDescriptor = descriptor
    this.closeMoreMenu()
    this.lensToolbar.root.classList.add('is-visible')
    setCssStyles(this.lensToolbar.root, {
      left: `${position.left}px`,
      top: `${position.top}px`,
    })
    void this.refreshCollectState(this.lensToolbar, descriptor)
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
    this.closeMoreMenu()
    this.lensToolbar.root.classList.remove('is-visible')
    this.currentDoc = null
    this.currentDescriptor = null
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
    toolbar.applyCollectState(await isImageCollected(descriptor.imageUrl, descriptor.docUrl))
  }

  private createPageRange = (doc: IPdfDocument) => {
    const pageEl = doc.getContentContainer() ?? this.renderer.getPageView(doc.pageNumber)?.div
    if (!pageEl) {
      throw new Error('Image not found')
    }
    const range = pageEl.ownerDocument.createRange()
    range.selectNodeContents(pageEl)
    return range
  }

  private buildImageContentRange = (
    doc: IPdfDocument,
    descriptor: ImageDescriptor,
  ): FixedContentRange => {
    const pageEl = doc.getContentContainer() ?? this.renderer.getPageView(doc.pageNumber)?.div
    const geometry = doc.getPageGeometry()
    const width = pageEl?.clientWidth || geometry?.displayWidth || 100
    const height = pageEl?.clientHeight || geometry?.displayHeight || 100
    const dpr = window.devicePixelRatio ?? 1
    return {
      kind: 'fixed',
      geometries: [
        {
          pageNumber: doc.pageNumber,
          width,
          height,
          shape: 'rect',
          coords: [
            (descriptor.x ?? 8) / dpr,
            (descriptor.y ?? 8) / dpr,
            (descriptor.scaledWidth ?? 22) / dpr,
            (descriptor.scaledHeight ?? 22) / dpr,
          ],
          rotation: geometry?.rotation ?? 0,
        },
      ],
    }
  }

  private collectPdfImageContext = async (doc: IPdfDocument, descriptor: ImageDescriptor) => {
    const pageView = this.renderer.getPageView(doc.pageNumber)
    const pdfPage: unknown = pageView?.pdfPage
    const canvas = pageView?.canvas
    if (
      !canvas?.clientWidth ||
      !pdfPage ||
      typeof pdfPage !== 'object' ||
      !('getTextContent' in pdfPage) ||
      !('getViewport' in pdfPage)
    ) {
      return ''
    }
    const page = pdfPage as pdfjsLib.PDFPageProxy
    const dpr = window.devicePixelRatio || 1
    const changeOrientation = ((pageView?.rotation ?? 0) % 180) !== 0
    const width = (descriptor.scaledWidth ?? 0) / dpr
    const height = (descriptor.scaledHeight ?? 0) / dpr
    const base = page.getViewport({ scale: 1 })
    if (!base.width) {
      return ''
    }
    const viewport = page.getViewport({ scale: canvas.clientWidth / base.width })
    const textContent = await page.getTextContent()
    const fragments = textContent.items.flatMap((item) => {
      if (!('str' in item) || !item.str?.trim() || !item.transform || item.transform.length < 6) {
        return []
      }
      const point = mapPdfTextItem(viewport.transform, item.transform)
      return [{ text: item.str, x: point.x, y: point.y, height: point.height }]
    })
    return collectNearbyPdfText(fragments, {
      y: (descriptor.y ?? 0) / dpr,
      height: changeOrientation ? width : height,
    })
  }

  private askAiAboutDescriptor = async (
    doc: IPdfDocument,
    descriptor: ImageDescriptor,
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
      const blobObject = await this.resolveCollectBlob(doc, descriptor)
      const prepared = await prepareChatImageFromBlob(blobObject.data, 'image')
      let imageContext = ''
      try {
        imageContext = await this.collectPdfImageContext(doc, descriptor)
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
        url: doc.url,
        pageNumber: doc.pageNumber,
        tagName: descriptor.tagName,
        tagIndex: descriptor.tagIndex,
        pdfDest: descriptor.pdfDest,
      })
      requestAskAiAboutImage(this.reader, {
        images: [prepared.dataUrl],
        imageContext: imageContext || undefined,
        ...(citation ? { citation } : {}),
      })
    } catch {
      const template = this.reader.locale.getText(
        'pdf_image_error',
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

  private resolveCollectBlob = async (doc: IPdfDocument, descriptor: ImageDescriptor) => {
    const image = await this.extractor.getImage(doc.pageNumber, descriptor.imageUrl)
    if (!image) {
      throw new Error('Image not found')
    }
    const blobObject = await getBlob(image, getFlipOnlyMatrix(descriptor.matrix))
    if (!blobObject.data.size) {
      throw new Error('Image not found')
    }
    return blobObject
  }

  private async collectDescriptor(
    doc: IPdfDocument,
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
      descriptor.docUrl = String(doc.pageNumber)
      const blobObject = await this.resolveCollectBlob(doc, descriptor)
      const result = await toggleCollectedImage({
        imageUrl: descriptor.imageUrl,
        docUrl: descriptor.docUrl,
        blob: blobObject.data,
        target: this.createPageRange(doc),
        contentRange: this.buildImageContentRange(doc, descriptor),
        text: '',
        nameHint: descriptor.imageUrl + blobObject.extension,
      })
      toolbar?.applyCollectState(result.collected)
      this.reader.notifier.success(
        result.collected
          ? this.reader.locale.getText('pdf_image_collected', 'Image collected')
          : this.reader.locale.getText('pdf_image_uncollected', 'Collected image removed'),
      )
    } catch {
      const template = this.reader.locale.getText(
        'pdf_image_error',
        'Image action failed: {message}',
      )
      this.reader.notifier.error(
        template.replace(
          '{message}',
          this.reader.locale.getText('pdf_image_menu_collect', 'Collect image'),
        ),
      )
    } finally {
      this.busyAction = null
      if (toolbar) {
        toolbar.collectButton.disabled = false
      }
    }
  }

  private async exportImage(
    doc: IPdfDocument,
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
      descriptor.docUrl = String(doc.pageNumber)
      const image = await this.extractor.getImage(doc.pageNumber, descriptor.imageUrl)
      if (!image) {
        throw new Error('Image not found')
      }
      const matrix = getFlipOnlyMatrix(descriptor.matrix)
      if (action === 'download') {
        const blobObject = await getBlob(image, matrix)
        const fileName = getFileName(descriptor.imageUrl + blobObject.extension)
        await saveExportedImage(fileName, blobObject.data)
      } else {
        await copyExportedImage(image, matrix)
        this.reader.notifier.success(this.reader.locale.getText('pdf_image_copied', 'Image copied'))
      }
    } catch {
      if (action === 'download') {
        this.reader.notifier.error(this.reader.locale.getText('reader.fileSaveFailed', 'Could not save.'))
      } else {
        const template = this.reader.locale.getText(
          'pdf_image_error',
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
        if (await isImageCollected(descriptor.imageUrl, descriptor.docUrl)) {
          this.collectedViewerIds.add(descriptor.id)
        }
      }),
    )
  }

  private toViewerItem = (
    descriptor: ImageDescriptor,
    sortKey?: ImageViewerItem['sortKey'],
  ): ImageViewerItem => {
    const accessible = descriptor.accessibleImageUrl
    const canReuse = !!accessible && !accessible.startsWith('blob:')
    return {
      id: descriptor.id,
      src: canReuse ? accessible : undefined,
      width: descriptor.width,
      height: descriptor.height,
      matrix: descriptor.matrix,
      fileName: descriptor.imageUrl,
      scaledWidth: descriptor.scaledWidth,
      scaledHeight: descriptor.scaledHeight,
      sortKey,
    }
  }

  private viewerItemsForPage = (descriptors: ImageDescriptor[], pageNumber: number) =>
    descriptors.map((descriptor, index) => this.toViewerItem(descriptor, [pageNumber, index]))

  private resolvePageNumber = (docUrl?: string) => {
    const pageNumber = Number.parseInt(docUrl ?? '', 10)
    return Number.isNaN(pageNumber) ? 1 : pageNumber
  }

  private normalizeRotationDegree = (degree: number) => {
    const normalized = degree % 360
    return normalized < 0 ? normalized + 360 : normalized
  }

  private locateDescriptor = async (item: ImageViewerItem, _index: number) => {
    const descriptor = this.descriptorsById.get(item.id)
    if (!descriptor) return
    // docUrl may be a bare page number ("5"). Numeric FileLocation urls are 0-based
    // document indexes, so pass the real document url and a 1-based page unit.
    const pageNumber = this.resolvePageNumber(descriptor.docUrl)
    const doc = this.renderer.getDocuments().find((page) => page.pageNumber === pageNumber)
    const location = new FileLocation(doc?.url ?? `${pageNumber}.pdf`, undefined, 'page')
    location.current = pageNumber
    location.tagName = descriptor.tagName
    location.tagIndex = descriptor.tagIndex
    location.pdfDest = descriptor.pdfDest
    location.offsetTop = 10
    location.precise = true
    if (this.openedImageId && item.id !== this.openedImageId) {
      location.storeCurrent = true
      location.from = 'internal-link'
    }
    this.renderer.owner.context.currentLocation = location
    await this.renderer.navigator.goto(location)
  }

  private prepareViewerItem = async (item: ImageViewerItem): Promise<{
    src: string
    width: number
    height: number
  }> => {
    const descriptor = this.descriptorsById.get(item.id)
    if (!descriptor) {
      throw new Error('Image not found')
    }
    let requestImageUrl = item.src ?? descriptor.accessibleImageUrl
    let width = item.width ?? descriptor.width
    let height = item.height ?? descriptor.height
    if (!requestImageUrl || requestImageUrl.startsWith('blob:') || !width || !height) {
      const pageNumber = this.resolvePageNumber(descriptor.docUrl)
      const imageData = await this.renderer.getImage(pageNumber, descriptor.imageUrl, {
        maxEdge: PDF_PREVIEW_MAX_EDGE,
        releasePage: pageNumber !== this.visiblePdfPageNumber(),
      })
      if (!imageData) {
        throw new Error('Image not found')
      }
      const blobObject = await createBlobUrl(imageData)
      requestImageUrl = blobObject.url
      width = blobObject.width
      height = blobObject.height
    }
    if ((!width || !height) && requestImageUrl) {
      const imageSize = await getImageSize(requestImageUrl)
      width = imageSize.width
      height = imageSize.height
    }
    if (!requestImageUrl || !width || !height) {
      throw new Error('Image not found')
    }
    descriptor.accessibleImageUrl = requestImageUrl
    descriptor.width = width
    descriptor.height = height
    item.src = requestImageUrl
    item.width = width
    item.height = height
    return { src: requestImageUrl, width, height }
  }

  private exportViewerSource = async (item: ImageViewerItem, rotationDegree: number) => {
    const descriptor = this.descriptorsById.get(item.id)
    if (!descriptor) {
      throw new Error('Image not found')
    }
    const image = await this.renderer.getImage(
      this.resolvePageNumber(descriptor.docUrl),
      descriptor.imageUrl,
    )
    if (!image) {
      throw new Error('Image not found')
    }
    const normalizedDegree = this.normalizeRotationDegree(rotationDegree)
    const flipMatrix = getFlipOnlyMatrix(descriptor.matrix)
    if (normalizedDegree === 0) {
      return { source: image, matrix: flipMatrix }
    }
    const baseBlob = await getBlob(image, flipMatrix)
    const baseWidth = baseBlob.width
    const baseHeight = baseBlob.height
    const isQuarterTurn = normalizedDegree === 90 || normalizedDegree === 270
    const canvas = createEl('canvas')
    canvas.width = isQuarterTurn ? baseHeight : baseWidth
    canvas.height = isQuarterTurn ? baseWidth : baseHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Canvas not supported')
    }
    const bitmap = await createImageBitmap(baseBlob.data)
    try {
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate((normalizedDegree * Math.PI) / 180)
      ctx.drawImage(bitmap, -baseWidth / 2, -baseHeight / 2, baseWidth, baseHeight)
    } finally {
      bitmap.close()
    }
    return { source: canvas, matrix: undefined }
  }

  private async ensureViewer() {
    if (this.imageViewer) {
      return this.imageViewer
    }
    const locale = this.reader.locale
    const { pushHistoryState, historyBack } = useMobileHistoryStack()
    this.imageViewer = new ImageViewer(
      document.body,
      {
        texts: {
          copy: locale.getText('pdf_image_copy', 'Copy image'),
          download: locale.getText('pdf_image_download', 'Download image'),
          share: locale.getText('pdf_image_share', 'Share'),
          rotate: locale.getText('pdf_image_rotate', 'Rotate'),
          close: locale.getText('pdf_image_close', 'Close'),
          locate: locale.getText('pdf_image_locate', 'Go to image location'),
          loading: locale.getText('pdf_image_loading', 'Loading...'),
          copied: locale.getText('pdf_image_copied', 'Image copied'),
          downloaded: locale.getText('pdf_image_downloaded', 'Image downloaded'),
          more: locale.getText('pdf_image_more', 'More'),
          hideToolbar: locale.getText('pdf_image_hide_toolbar', 'Hide toolbar'),
          error: locale.getText('pdf_image_error', 'Image action failed: {message}'),
          saveFailed: locale.getText('reader.fileSaveFailed', 'Could not save.'),
        },
        downloadFile: saveExportedImage,
        notifier: this.reader.notifier,
        prepare: async (item) => {
          try {
            return await this.prepareViewerItem(item)
          } catch (error) {
            if (item.id === this.openedImageId) {
              this.openedImageLoadFailed = true
            }
            throw error
          }
        },
        onIndexChange: (_index, item) => {
          const pageNumber = item.sortKey?.[0]
          if (pageNumber) {
            void this.expandImageWindow(pageNumber)
          }
        },
        exportSource: (item, rotation) => this.exportViewerSource(item, rotation),
        onLocate: (item, index) => this.locateDescriptor(item, index),
        canLocate: (item) => {
          const descriptor = this.descriptorsById.get(item.id)
          return !!descriptor?.pdfDest || !!descriptor?.docUrl
        },
        extraActions: [
          {
            id: 'ask-ai',
            title: locale.getText('reader.askAi', 'Ask AI'),
            icon: IMAGE_ICONS.askAi,
            onClick: async (item) => {
              const descriptor = this.descriptorsById.get(item.id)
              if (!descriptor) {
                return
              }
              const pageNumber = this.resolvePageNumber(descriptor.docUrl)
              const doc =
                this.renderer.getDocuments().find((page) => page.pageNumber === pageNumber) ??
                this.currentDoc
              if (!doc) {
                return
              }
              await this.askAiAboutDescriptor(doc, descriptor)
            },
          },
          {
            id: 'collect',
            title: locale.getText('pdf_image_menu_collect', 'Collect image'),
            icon: IMAGE_ICONS.collect,
            getTitle: (item) => {
              const descriptor = this.descriptorsById.get(item.id)
              return descriptor && this.collectedViewerIds.has(descriptor.id)
                ? locale.getText('pdf_image_menu_uncollect', 'Remove collected image')
                : locale.getText('pdf_image_menu_collect', 'Collect image')
            },
            getIcon: (item) => {
              const descriptor = this.descriptorsById.get(item.id)
              return descriptor && this.collectedViewerIds.has(descriptor.id)
                ? IMAGE_ICONS.collectFilled
                : IMAGE_ICONS.collect
            },
            onClick: async (item) => {
              const descriptor = this.descriptorsById.get(item.id)
              if (!descriptor) {
                return
              }
              const pageNumber = this.resolvePageNumber(descriptor.docUrl)
              const doc =
                this.renderer.getDocuments().find((item) => item.pageNumber === pageNumber) ??
                this.currentDoc
              if (!doc) {
                return
              }
              await this.collectDescriptor(doc, descriptor)
              if (await isImageCollected(descriptor.imageUrl, descriptor.docUrl)) {
                this.collectedViewerIds.add(descriptor.id)
              } else {
                this.collectedViewerIds.delete(descriptor.id)
              }
            },
          },
        ],
        onClose: () => {
          this.imageWindowToken += 1
          this.scannedImagePages.clear()
          this.openedImageLoadFailed = false
          if (this.loadImagesOptions) {
            this.loadImagesOptions.aborted = () => true
          }
          for (const cached of this.descriptorsById.values()) {
            if (cached.accessibleImageUrl?.startsWith('blob:')) {
              cached.accessibleImageUrl = undefined
            }
          }
        },
        onRevokeSrc: (src) => {
          for (const cached of this.descriptorsById.values()) {
            if (cached.accessibleImageUrl === src) {
              cached.accessibleImageUrl = undefined
            }
          }
        },
      },
      {
        fullscreen: true,
        zIndex: 10000,
        preloadRadius: 1,
        disposeDistance: isHandheldPdfDevice() ? 2 : undefined,
        awaitNeighborsBeforeOpen: false,
        historyBridge: {
          shouldTrack: () => true,
          pushState: pushHistoryState,
          back: historyBack,
        },
      },
      this.share,
      this.chrome,
    )
    return this.imageViewer
  }

  private visiblePdfPageNumber = () => this.renderer.getPdfViewer().currentPageNumber

  private imagePageWindow = (center: number) => {
    const total = this.renderer.numberOfPages
    const pages: number[] = []
    for (let offset = 0; offset <= IMAGE_PAGE_RADIUS; offset++) {
      const candidates = offset === 0 ? [center] : [center - offset, center + offset]
      for (const pageNumber of candidates) {
        if (pageNumber >= 1 && pageNumber <= total && !pages.includes(pageNumber)) {
          pages.push(pageNumber)
        }
      }
    }
    return pages
  }

  private expandImageWindow = (center: number) => {
    if (!isHandheldPdfDevice() || this.openedImageLoadFailed || !this.imageViewer) {
      return
    }
    this.imageWindowTask = this.imageWindowTask
      .then(() => this.expandImageWindowNow(center))
      .catch(() => undefined)
  }

  private expandImageWindowNow = async (center: number) => {
    if (!isHandheldPdfDevice() || this.openedImageLoadFailed || !this.imageViewer) {
      return
    }
    const token = this.imageWindowToken
    const viewer = this.imageViewer
    for (const pageNumber of this.imagePageWindow(center)) {
      if (token !== this.imageWindowToken || this.loadImagesOptions?.aborted?.()) {
        return
      }
      if (this.scannedImagePages.has(pageNumber)) {
        continue
      }
      this.scannedImagePages.add(pageNumber)
      const images = await this.extractor.loadPageImages(
        pageNumber,
        this.options.imageMinWidth,
        this.options.imageMinHeight,
        pageNumber !== this.visiblePdfPageNumber(),
      )
      if (token !== this.imageWindowToken || images.length === 0) {
        continue
      }
      for (const image of images) {
        image.docUrl = String(pageNumber)
      }
      this.rememberDescriptors(images)
      viewer.appendItems(this.viewerItemsForPage(images, pageNumber))
    }
  }

  private openViewer(doc: IPdfDocument, descriptor: ImageDescriptor) {
    if (this.imageOpenTask && this.imageOpenKey === descriptor.id) {
      return this.imageOpenTask
    }
    const task = this.openViewerNow(doc, descriptor).finally(() => {
      if (this.imageOpenTask === task) {
        this.imageOpenTask = null
        this.imageOpenKey = ''
      }
    })
    this.imageOpenKey = descriptor.id
    this.imageOpenTask = task
    return task
  }

  private createImageLoadingChip() {
    const chip = createEl('div', {
      cls: 'keepcape-image-loading-chip',
      attr: { role: 'status', 'aria-live': 'polite' },
    })
    const spinner = createEl('span', {
      cls: 'keepcape-image-loading-chip__spinner',
      attr: { 'aria-hidden': 'true' },
    })
    const label = createEl('span', { cls: 'keepcape-image-loading-chip__label' })
    chip.append(spinner, label)
    return chip
  }

  private showImageLoadingChip(doc: IPdfDocument, descriptor: ImageDescriptor) {
    const chip = this.imageLoadingChip
    if (!chip) {
      return 0
    }
    const frame = this.imageFrameInSurface(doc, descriptor)
    this.imageLoadingSerial += 1
    const serial = this.imageLoadingSerial
    if (!frame) {
      chip.classList.remove('is-visible')
      return serial
    }
    const label = chip.querySelector('.keepcape-image-loading-chip__label')
    if (label) {
      label.textContent = this.reader.locale.getText('pdf_image_loading', '加载中...')
    }
    setCssStyles(chip, {
      left: `${frame.left + frame.width / 2}px`,
      top: `${frame.top + frame.height - LENS_INSET_PX}px`,
    })
    chip.classList.add('is-visible')
    return serial
  }

  private hideImageLoadingChip(serial: number) {
    if (serial !== this.imageLoadingSerial) {
      return
    }
    this.imageLoadingChip?.classList.remove('is-visible')
  }

  private async openViewerNow(doc: IPdfDocument, descriptor: ImageDescriptor) {
    this.lensToolbar.browseButton.classList.add('is-loading')
    const loadingSerial = this.showImageLoadingChip(doc, descriptor)
    this.openedImageLoadFailed = false
    this.imageWindowToken += 1
    this.scannedImagePages.clear()
    try {
      descriptor.docUrl = String(doc.pageNumber)
      const pageImages = this.extractor.getCachedPageImages(doc.pageNumber)
      for (const image of pageImages) {
        image.docUrl = String(doc.pageNumber)
      }
      const descriptors = pageImages.some((item) => item.id === descriptor.id)
        ? pageImages
        : [descriptor, ...pageImages]
      this.rememberDescriptors(descriptors)
      await this.refreshCollectedViewerIds(descriptors)
      const items = this.viewerItemsForPage(descriptors, doc.pageNumber)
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
      if (isHandheldPdfDevice()) {
        if (!this.openedImageLoadFailed) {
          this.scannedImagePages.add(doc.pageNumber)
          void this.expandImageWindow(doc.pageNumber)
        }
        return
      }
      this.loadImagesOptions = new ExtractImageOptions()
      this.loadImagesOptions.minWidth = this.options.imageMinWidth
      this.loadImagesOptions.minHeight = this.options.imageMinHeight
      void this.renderer.getImages(this.loadImagesOptions, (_url, images) => {
        this.rememberDescriptors(images)
        const pageNumber = Number.parseInt(_url, 10)
        viewer.appendItems(
          this.viewerItemsForPage(images, Number.isNaN(pageNumber) ? 0 : pageNumber),
        )
      })
    } finally {
      this.lensToolbar.browseButton.classList.remove('is-loading')
      this.hideImageLoadingChip(loadingSerial)
    }
  }

  async dispose(): Promise<void> {
    this.unbindEvents()
    this.cancelHideLens()
    this.hideLensNow()
    this.mobileLensHost.remove()
    this.lensToolbar.root.remove()
    this.imageLoadingChip?.remove()
    this.imageLoadingChip = null
    if (this.loadImagesOptions) {
      this.loadImagesOptions.aborted = () => true
    }
    await this.imageViewer?.dispose()
    this.imageViewer = null
    await this.detector.dispose()
    await this.extractor.dispose()
  }
}
