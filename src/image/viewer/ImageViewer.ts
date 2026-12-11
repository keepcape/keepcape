import { AnimationClassName, BrowserCapabilities } from '@foxycape/core/kernal'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import { getFileName } from '@foxycape/core/kernal/common/path'
import { isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import { compareTagName } from '@foxycape/core/kernal/html/finder'
import { getBlob } from '@foxycape/core/kernal/html/image'
import { copyExportedImage } from '@/image/saveImage'
import { useWindowDrag } from '@/window/windowDrag'
import { existsElement, injectCssContent, removeElement } from '@foxycape/core/kernal/html/injector'
import type PhotoSwipe from 'photoswipe'
import type Lightbox from 'photoswipe/lightbox'
import { IMAGE_ICONS } from '../imageIcons'
import { getFlipOnlyMatrix } from '../matrix'
import { appendEl, createDiv, createEl, emptyEl, setSvgIcon } from '../dom'
import { bindPhotoSwipeZoomInteraction } from './bindPhotoSwipeZoomInteraction'
import { createPhotoSwipeZoomInteractionOptions } from './photoSwipeZoomLevels'
import {
  IMAGE_VIEWER_CAPTION_INSET_LEFT_VAR,
  IMAGE_VIEWER_CAPTION_INSET_RIGHT_VAR,
  IMAGE_VIEWER_DESKTOP_ARROWS_CLASS,
  type ImageViewerChromeSource,
  readImageViewerCaptionPadding,
  shouldShowImageViewerArrows,
  subscribeImageViewerCaptionChanges,
} from './imageViewerChrome'
import { shouldNotifyImageLoadError } from './shouldNotifyImageLoadError'
import type {
  ImageViewerCallbacks,
  ImageViewerHistoryTarget,
  ImageViewerItem,
  ImageViewerOptions,
  ImageViewerShare,
} from './types'

const ICONS = {
  download: IMAGE_ICONS.download,
  share: IMAGE_ICONS.share,
  copy: IMAGE_ICONS.copy,
  rotate: IMAGE_ICONS.rotate,
  locate: IMAGE_ICONS.locate,
  close: IMAGE_ICONS.close,
  loader: IMAGE_ICONS.loader,
  more: IMAGE_ICONS.moreHorizontal,
  chevronDown: IMAGE_ICONS.chevronDown,
} as const

const DEFAULT_HTML_DATA_KEY = 'defaultHtml'
const DEFAULT_TITLE_DATA_KEY = 'defaultTitle'
const FULLSCREEN_POSITION_CSS =
  '.pswp { position: fixed !important; inset: 0 !important; width: 100% !important; height: 100% !important; contain: none !important; }'
const EMBEDDED_POSITION_CSS = '.pswp { position: absolute !important; }'

type ImageSlideData = {
  imageId: string
  src?: string
  width?: number
  height?: number
  matrix?: ImageViewerItem['matrix']
}

export class ImageViewer {
  private lightbox: Lightbox | null = null
  private readonly target: HTMLElement
  private readonly isFullscreen: boolean
  private readonly resizeObserver: ResizeObserver
  private readonly pswpPositionCssId = getRandomId()
  private items: ImageViewerItem[] = []
  private readonly ownedBlobUrls = new Set<string>()
  private readonly revokedBlobUrls = new Set<string>()
  private readonly customCssId = getRandomId(true)
  private readonly photoswipeCssId = getRandomId(true)
  private readonly historyTarget: ImageViewerHistoryTarget = { layer: 'image-viewer' }
  private initialized = false
  private locateButton: HTMLElement | null = null
  private shareButton: HTMLButtonElement | null = null
  private shareReady: { blob: Blob; fileName: string } | null = null
  private sharePrepareToken = 0
  private extraActionButtons = new Map<string, HTMLElement>()
  private arrowPrevButton: HTMLElement | null = null
  private arrowNextButton: HTMLElement | null = null
  private skipChangePrepare = false
  private loadGeneration = 0
  private openingIndex: number | undefined
  private anchorImageId: string | undefined
  private anchorCommitted = false
  private readonly loadPromises = new Map<string, Promise<void>>()
  private pendingItems: ImageViewerItem[] = []
  private flushFrame = 0
  private isMerging = false
  private captionInsetGeneration = 0
  private unsubscribeCaptionInset: (() => void) | undefined
  private layoutFrame = 0

  constructor(
    rootElement: HTMLElement | null,
    private readonly callbacks: ImageViewerCallbacks,
    private readonly viewerOptions: ImageViewerOptions = {},
    private readonly share?: ImageViewerShare,
    private readonly chrome?: ImageViewerChromeSource,
  ) {
    this.isFullscreen = viewerOptions.fullscreen ?? true
    this.target =
      rootElement ??
      (typeof document !== 'undefined' ? document.body : createDiv())

    this.resizeObserver = new ResizeObserver(() => {
      this.updateViewerSize()
    })

    if (this.isFullscreen) {
      this.resizeObserver.observe(document.documentElement)
      window.addEventListener('resize', this.onWindowResize)
    } else {
      this.resizeObserver.observe(this.target)
    }
    this.ensurePositionCss()
  }

  private get preloadRadius() {
    return this.viewerOptions.preloadRadius ?? 1
  }

  private get disposeDistance() {
    return this.viewerOptions.disposeDistance ?? 10
  }

  private getViewportSize = () => {
    if (this.isFullscreen) {
      return {
        x: window.innerWidth,
        y: window.innerHeight,
      }
    }
    return {
      x: this.target.clientWidth,
      y: this.target.clientHeight,
    }
  }

  private updateViewerSize = () => {
    if (!this.lightbox?.pswp) return
    this.lightbox.pswp.updateSize(true)
    this.settleMainScroll()
  }

  private settleMainScroll = () => {
    const pswp = this.lightbox?.pswp
    const mainScroll = pswp?.mainScroll
    if (!mainScroll?.isShifted() || pswp.gestures.isDragging) {
      return
    }
    mainScroll.moveIndexBy(0, false)
  }

  private onWindowResize = () => {
    this.updateViewerSize()
  }

  private buildImageSource(item: ImageViewerItem): ImageSlideData {
    return {
      imageId: item.id,
      src: item.src,
      width: item.width,
      height: item.height,
      matrix: item.matrix,
    }
  }

  private getPlaceholderDimensions(item: ImageViewerItem) {
    return {
      width: item.width && item.width > 0 ? item.width : 800,
      height: item.height && item.height > 0 ? item.height : 600,
    }
  }

  private buildInitialSlideData(item: ImageViewerItem): ImageSlideData {
    const { width, height } = this.getPlaceholderDimensions(item)
    return {
      imageId: item.id,
      src: item.src,
      width,
      height,
      matrix: item.matrix,
    }
  }

  private positionStyleRoot = () =>
    this.isFullscreen ? (document.head ?? this.target) : this.target

  private ensurePositionCss = () => {
    const root = this.positionStyleRoot()
    if (!root || existsElement(root, this.pswpPositionCssId)) return
    injectCssContent(
      root,
      this.isFullscreen ? FULLSCREEN_POSITION_CSS : EMBEDDED_POSITION_CSS,
      false,
      this.pswpPositionCssId,
    )
  }

  private injectStyles = async () => {
    if (!this.initialized) return
    this.ensurePositionCss()
    const root = this.isFullscreen
      ? document.head
      : compareTagName(this.target.tagName, 'BODY')
        ? this.target.ownerDocument
        : this.target
    if (!root) return

    if (!existsElement(root, this.customCssId)) {
      const { default: css } = await import('./style.css?raw')
      if (!this.initialized) return
      if (css) {
        injectCssContent(root, css.toString(), false, this.customCssId)
      }
    }

    if (!this.initialized) return
    if (!existsElement(root, this.photoswipeCssId)) {
      const { default: photoswipeCss } = await import('photoswipe/style.css?raw')
      if (!this.initialized || existsElement(root, this.photoswipeCssId)) return
      if (photoswipeCss) {
        injectCssContent(root, photoswipeCss.toString(), false, this.photoswipeCssId)
      }
    }
  }

  private removeStyles = () => {
    const styleRoot = this.positionStyleRoot()
    const contentRoot = this.isFullscreen
      ? document.head
      : compareTagName(this.target.tagName, 'BODY')
        ? this.target.ownerDocument
        : this.target
    if (contentRoot) {
      removeElement(contentRoot, this.customCssId)
      removeElement(contentRoot, this.photoswipeCssId)
    }
    removeElement(styleRoot, this.pswpPositionCssId)
  }

  private cancelLayoutFrame = () => {
    if (!this.layoutFrame) return
    cancelAnimationFrame(this.layoutFrame)
    this.layoutFrame = 0
  }

  private scheduleLayoutAfterOpen = () => {
    this.cancelLayoutFrame()
    this.layoutFrame = requestAnimationFrame(() => {
      this.layoutFrame = 0
      const pswp = this.lightbox?.pswp
      if (!pswp || pswp.isDestroying) return
      pswp.updateSize(true)
    })
  }

  async initialize(): Promise<void> {
    if (this.initialized) return

    const { default: PhotoSwipeLightbox } = await import('photoswipe/lightbox')
    this.lightbox = new PhotoSwipeLightbox({
      appendToEl: this.target,
      close: false,
      zoom: false,
      allowPanToNext: true,
      arrowPrev: false,
      arrowNext: false,
      wheelToZoom: true,
      arrowKeys: true,
      preloadFirstSlide: false,
      clickToCloseNonZoomable: this.viewerOptions.clickToCloseNonZoomable ?? false,
      closeOnVerticalDrag: this.viewerOptions.closeOnVerticalDrag ?? true,
      bgClickAction: this.viewerOptions.closeOnBgClick ? 'close' : false,
      returnFocus: false,
      bgOpacity: 1,
      maxZoomLevel: 4,
      ...createPhotoSwipeZoomInteractionOptions(),
      preload: [0, 0],
      dataSource: [],
      pswpModule: () => import('photoswipe'),
      getViewportSizeFn: () => this.getViewportSize(),
    })

    this.lightbox.on('init', () => {
      void this.injectStyles()
    })

    // PhotoSwipe reads options.index before creating the center slide.
    // Earlier images may already have been inserted, so pin the clicked image here.
    this.lightbox.on('firstUpdate', () => {
      this.pinAnchorSlide()
    })

    this.lightbox.on('initialLayout', () => {
      if (this.lightbox?.pswp?.element) {
        this.lightbox.pswp.element.style.setProperty(
          'z-index',
          String(this.viewerOptions.zIndex ?? 10000),
          'important',
        )
      }
      this.syncDesktopArrowsClass()
      void this.syncCaptionInset()

      const bridge = this.viewerOptions.historyBridge
      if (bridge?.shouldTrack()) {
        this.historyTarget.closed = false
        bridge.pushState(this.historyTarget, () => this.close())
      }
    })

    this.lightbox.on('openingAnimationEnd', () => {
      this.scheduleLayoutAfterOpen()
    })

    this.lightbox.on('close', () => {
      this.cancelLayoutFrame()
      this.invalidateShareReady()
      this.shareButton = null
      this.loadGeneration += 1
      this.loadPromises.clear()
      this.pendingItems = []
      this.cancelFlush()
      this.openingIndex = undefined
      this.anchorImageId = undefined
      this.anchorCommitted = false
      this.disposeDistantImages(-1)
      this.viewerOptions.historyBridge?.back(this.historyTarget)
      this.callbacks.onClose?.()
    })

    this.lightbox.on('pointerDown', this.beforePointerMove)
    this.lightbox.on('pointerUp', () => {
      this.afterPointerMove()
      this.scheduleFlushPendingItems()
    })

    this.lightbox.on('keydown', (event) => {
      if (event.originalEvent.key === 'Escape') {
        event.preventDefault()
      }
    })

    this.lightbox.on('init', () => {
      bindPhotoSwipeZoomInteraction(this.lightbox?.pswp)
    })

    this.lightbox.on('loadComplete', ({ slide }) => {
      if (!slide?.content?.element) return
      const element = slide.content.element
      element.removeAttribute('degree')
      delete element.dataset.pdfFlipTransform
      const slideData = slide.content.data as ImageSlideData | undefined
      const flipMatrix = getFlipOnlyMatrix(slideData?.matrix)
      if (flipMatrix?.toStyle) {
        element.dataset.pdfFlipTransform = flipMatrix.toStyle()
        element.style.transform = flipMatrix.toStyle()
      }
      const pswp = this.lightbox?.pswp
      if (pswp && slide === pswp.currSlide) {
        this.scheduleSharePrepare(pswp)
      }
    })

    this.lightbox.on('change', () => {
      const pswp = this.lightbox?.pswp
      if (!pswp) return
      if (pswp.opener.isOpen) {
        pswp.updateSize()
        this.settleMainScroll()
      }
      const currentIndex = pswp.currIndex
      this.resetLocateButtonState()
      this.resetExtraActionState()
      this.updateArrowVisibility()
      if (currentIndex >= 0 && !this.skipChangePrepare) {
        void this.prepareImage(currentIndex)
        const item = this.items[currentIndex]
        if (item) {
          this.callbacks.onIndexChange?.(currentIndex, item)
        }
        if (this.anchorCommitted && item && item.id !== this.anchorImageId) {
          this.anchorImageId = undefined
        }
        this.anchorCommitted = true
      }
      this.scheduleSharePrepare(pswp)
    })

    this.lightbox.on('uiRegister', () => {
      const pswp = this.lightbox?.pswp
      if (!pswp) return

      pswp.ui.registerElement({
        name: 'keepcapeArrowPrev',
        className: 'pswp__button--arrow--prev',
        title: 'Previous',
        order: 10,
        isButton: true,
        appendTo: 'wrapper',
        html: {
          isCustomSVG: true,
          size: 60,
          inner: '<path d="M29 43l-3 3-16-16 16-16 3 3-13 13 13 13z" id="pswp__icn-arrow"/>',
          outlineID: 'pswp__icn-arrow',
        },
        onClick: () => {
          this.lightbox?.pswp?.prev()
        },
        onInit: (el) => {
          this.arrowPrevButton = el
          this.initArrowButton(el, pswp, false)
          this.updateArrowVisibility()
        },
      })

      pswp.ui.registerElement({
        name: 'keepcapeArrowNext',
        className: 'pswp__button--arrow--next',
        title: 'Next',
        order: 11,
        isButton: true,
        appendTo: 'wrapper',
        html: {
          isCustomSVG: true,
          size: 60,
          inner: '<use xlink:href="#pswp__icn-arrow"/>',
          outlineID: 'pswp__icn-arrow',
        },
        onClick: () => {
          this.lightbox?.pswp?.next()
        },
        onInit: (el) => {
          this.arrowNextButton = el
          this.initArrowButton(el, pswp, true)
          this.updateArrowVisibility()
        },
      })

      pswp.ui.registerElement({
        name: 'zoom-button',
        order: 8,
        tagName: 'div',
        appendTo: 'wrapper',
        onInit: (el, instance) => {
          el.classList.add('keepcape-pswp-zoom-ui')

          const indicator = appendEl(el, 'div', { cls: 'keepcape-pswp-zoom-indicator' })

          instance.on('zoomPanUpdate', (event) => {
            if (event.slide === instance.currSlide) {
              indicator.innerText = `${Math.round(instance.currSlide.currZoomLevel * 100)}%`
            }
          })
        },
      })

      pswp.ui.registerElement({
        name: 'bottom-buttons',
        order: 8,
        tagName: 'div',
        appendTo: 'wrapper',
        onInit: (el, instance) => {
          el.classList.add('keepcape-pswp-bottom-ui')

          const buttonsContainer = appendEl(el, 'div', { cls: 'button-containers' })
          this.appendButtons(buttonsContainer, instance)
        },
      })
    })

    this.lightbox.init()
    this.unsubscribeCaptionInset = subscribeImageViewerCaptionChanges(() => {
      void this.syncCaptionInset()
    }, this.chrome)
    this.initialized = true
  }

  private syncDesktopArrowsClass = () => {
    const element = this.lightbox?.pswp?.element
    if (!element) return
    element.classList.toggle(IMAGE_VIEWER_DESKTOP_ARROWS_CLASS, BrowserCapabilities.canHover())
  }

  private syncCaptionInset = async () => {
    const generation = ++this.captionInsetGeneration
    const element = this.lightbox?.pswp?.element
    if (!element) return
    const padding = this.isFullscreen
      ? await readImageViewerCaptionPadding(this.chrome)
      : { left: 0, right: 0 }
    if (generation !== this.captionInsetGeneration) return
    element.style.setProperty(IMAGE_VIEWER_CAPTION_INSET_LEFT_VAR, `${padding.left}px`)
    element.style.setProperty(IMAGE_VIEWER_CAPTION_INSET_RIGHT_VAR, `${padding.right}px`)
  }

  private initArrowButton = (element: HTMLElement, pswp: PhotoSwipe, isNextButton: boolean) => {
    element.classList.add('pswp__button--arrow')
    element.setAttribute('aria-controls', 'pswp__items')
    pswp.on('change', () => {
      if (!pswp.options.loop) {
        if (isNextButton) {
          ;(element as HTMLButtonElement).disabled = !(pswp.currIndex < pswp.getNumItems() - 1)
        } else {
          ;(element as HTMLButtonElement).disabled = !(pswp.currIndex > 0)
        }
      }
    })
  }

  private updateArrowVisibility = () => {
    const show = shouldShowImageViewerArrows({
      imageCount: this.items.length,
      canHover: BrowserCapabilities.canHover(),
    })
    const display = show ? '' : 'none'
    if (this.arrowPrevButton) {
      this.arrowPrevButton.style.display = display
    }
    if (this.arrowNextButton) {
      this.arrowNextButton.style.display = display
    }
  }

  private setButtonIconHtml = (button: HTMLElement, html: string) => {
    emptyEl(button)
    setSvgIcon(button, html)
  }

  private createActionButton = (
    parent: HTMLElement,
    html: string,
    title: string,
    onClick: () => void,
  ) => {
    const noDragClass = useWindowDrag().noDragAttrs.class
    const button = appendEl(parent, 'button', {
      cls: noDragClass
        ? `pswp__button pswp-button pswp-custom-button ${noDragClass}`
        : 'pswp__button pswp-button pswp-custom-button',
      attr: { type: 'button', rel: 'noopener', title },
    })
    this.setButtonIconHtml(button, html)
    button.dataset[DEFAULT_HTML_DATA_KEY] = html
    button.dataset[DEFAULT_TITLE_DATA_KEY] = title

    // PhotoSwipe listens on the scroll wrap / window. After a swipe the first
    // `click` is often suppressed (mainScroll still shifted, or the browser
    // drops the post-drag click). Drive the action from pointerup instead,
    // but only when the gesture started on this button.
    let activePointerId: number | null = null
    let handledByPointer = false
    const isolateFromPhotoSwipe = (event: Event) => {
      event.stopPropagation()
    }
    const runAction = () => {
      this.settleMainScroll()
      onClick()
    }

    button.addEventListener('pointerdown', (event) => {
      isolateFromPhotoSwipe(event)
      if (event.button !== 0) {
        return
      }
      activePointerId = event.pointerId
    })
    button.addEventListener('pointerup', (event) => {
      isolateFromPhotoSwipe(event)
      if (activePointerId !== event.pointerId) {
        return
      }
      activePointerId = null
      handledByPointer = true
      event.preventDefault()
      runAction()
    })
    button.addEventListener('pointercancel', (event) => {
      isolateFromPhotoSwipe(event)
      if (activePointerId === event.pointerId) {
        activePointerId = null
      }
    })
    button.addEventListener('click', (event) => {
      isolateFromPhotoSwipe(event)
      event.preventDefault()
      if (handledByPointer) {
        handledByPointer = false
        return
      }
      runAction()
    })
    return button
  }

  private setToolbarButtonsLoading = (
    container: HTMLElement,
    loading: boolean,
    activeButton: HTMLButtonElement,
    activeTitle: string,
  ) => {
    const buttons = container.querySelectorAll('button')
    buttons.forEach((button) => {
      if (!(button instanceof HTMLButtonElement)) {
        return
      }
      const actionButton = button
      actionButton.disabled = loading
      if (loading && actionButton === activeButton) {
        this.setButtonIconHtml(actionButton, ICONS.loader)
        actionButton.title = activeTitle
        actionButton.setAttribute('aria-busy', 'true')
        actionButton.classList.add('pswp-custom-button--loading')
        return
      }

      actionButton.classList.remove('pswp-custom-button--loading')
      actionButton.removeAttribute('aria-busy')
      const defaultHtml = actionButton.dataset[DEFAULT_HTML_DATA_KEY]
      if (defaultHtml) {
        this.setButtonIconHtml(actionButton, defaultHtml)
      }
      const defaultTitle = actionButton.dataset[DEFAULT_TITLE_DATA_KEY]
      if (defaultTitle) {
        actionButton.title = defaultTitle
      }
    })
    if (!loading) {
      this.setShareButtonEnabled(this.shareReady != null)
    }
  }

  private createAsyncActionButton = (
    parent: HTMLElement,
    html: string,
    title: string,
    loadingTitle: string,
    action: () => Promise<void>,
  ) => {
    const button = this.createActionButton(parent, html, title, () => {
      void (async () => {
        if (button.disabled) return
        this.setToolbarButtonsLoading(parent, true, button, loadingTitle)
        try {
          await action()
        } finally {
          this.setToolbarButtonsLoading(parent, false, button, title)
        }
      })()
    })
    return button
  }

  private isHandheldViewer = () =>
    typeof document !== 'undefined' && document.documentElement.classList.contains('is-mobile')

  private canUseSystemShare = () => {
    if (!this.share) return false
    if (this.share.prepareShare) return true
    return typeof navigator !== 'undefined' && typeof navigator.share === 'function'
  }

  private isShareAbort = (error: unknown) =>
    typeof error === 'object' &&
    error !== null &&
    'name' in error &&
    (error as { name?: string }).name === 'AbortError'

  private setShareButtonEnabled = (enabled: boolean) => {
    if (!this.shareButton) return
    this.shareButton.disabled = !enabled
  }

  private invalidateShareReady = () => {
    this.sharePrepareToken += 1
    this.shareReady = null
    this.setShareButtonEnabled(false)
  }

  private scheduleSharePrepare = (pswp: PhotoSwipe) => {
    if (!this.shareButton) return
    const token = ++this.sharePrepareToken
    this.shareReady = null
    this.setShareButtonEnabled(false)
    void this.prepareShareBlob(pswp, token)
  }

  private prepareShareBlob = async (pswp: PhotoSwipe, token: number) => {
    try {
      const current = await this.ensureCurrentItemReady(pswp)
      if (!current || token !== this.sharePrepareToken || pswp.currIndex !== current.index) return
      const rotationDegree = this.getSlideRotationDegree(pswp)
      const { source, matrix } = await this.resolveExportSource(current.item, rotationDegree)
      if (token !== this.sharePrepareToken || pswp.currIndex !== current.index) return
      const blobObject = await getBlob(source, matrix)
      if (token !== this.sharePrepareToken || pswp.currIndex !== current.index) return
      const fileName = getFileName(
        (current.item.fileName ?? current.item.src ?? 'image') + blobObject.extension,
      )
      const prepare = this.share?.prepareShare
      if (prepare) {
        await prepare(blobObject.data, fileName)
      }
      if (token !== this.sharePrepareToken || pswp.currIndex !== current.index) return
      this.shareReady = { blob: blobObject.data, fileName }
      this.setShareButtonEnabled(true)
    } catch {
      if (token === this.sharePrepareToken) {
        this.shareReady = null
        this.setShareButtonEnabled(false)
      }
    }
  }

  private shareCurrentImage = () => {
    const ready = this.shareReady
    if (!ready || !this.share) return
    let pending: Promise<void>
    try {
      pending = this.share.share(ready.blob, ready.fileName)
    } catch (error) {
      if (!this.isShareAbort(error)) {
        this.notifyError(this.callbacks.texts.share)
      }
      return
    }
    void pending.catch((error: unknown) => {
      if (this.isShareAbort(error)) return
      this.notifyError(this.callbacks.texts.share)
    })
  }

  private appendButtons = (parent: HTMLElement, pswp: PhotoSwipe) => {
    if (!this.isHandheldViewer()) {
      this.appendActionButtons(parent, pswp)
      return
    }
    const { texts } = this.callbacks
    parent.classList.add('is-collapsed')
    // The tap's click is hit-tested again after the toolbar opens, so it lands
    // on whatever button is now under the finger. Button actions run on
    // pointerup; stop that follow-up click before it reaches them.
    parent.addEventListener(
      'click',
      (event) => {
        event.preventDefault()
        event.stopPropagation()
      },
      true,
    )
    const moreButton = this.createActionButton(parent, ICONS.more, texts.more, () => {
      setTimeout(() => {
        parent.classList.remove('is-collapsed')
      }, 0)
    })
    moreButton.classList.add('keepcape-image-toolbar-toggle')

    const actions = appendEl(parent, 'div', { cls: 'keepcape-image-toolbar-actions' })
    const isolate = (event: Event) => {
      event.stopPropagation()
    }
    actions.addEventListener('pointerdown', isolate)
    actions.addEventListener('pointermove', isolate)
    this.appendActionButtons(actions, pswp)
    const hideButton = this.createActionButton(actions, ICONS.chevronDown, texts.hideToolbar, () => {
      setTimeout(() => {
        parent.classList.add('is-collapsed')
      }, 0)
    })
    hideButton.classList.add('keepcape-image-toolbar-hide')
    this.placeShareButtonAtFirstRowEnd(actions)
    const actionCount = actions.querySelectorAll(
      'button:not(.keepcape-image-close-button)',
    ).length
    actions.style.setProperty(
      '--keepcape-toolbar-columns',
      String(Math.max(1, Math.ceil(actionCount / 2))),
    )
  }

  private placeShareButtonAtFirstRowEnd = (actions: HTMLElement) => {
    const share = this.shareButton
    if (!share || share.parentElement !== actions) return
    const buttons = [...actions.querySelectorAll('button')].filter(
      (button) => button !== share && !button.classList.contains('keepcape-image-close-button'),
    )
    const columns = Math.max(1, Math.ceil((buttons.length + 1) / 2))
    const anchor = buttons[columns - 1]
    if (anchor) {
      actions.insertBefore(share, anchor)
      return
    }
    actions.appendChild(share)
  }

  private appendActionButtons = (parent: HTMLElement, pswp: PhotoSwipe) => {
    const { texts } = this.callbacks
    const loadingTitle = texts.loading

    this.createAsyncActionButton(parent, ICONS.download, texts.download, loadingTitle, async () => {
      const current = await this.ensureCurrentItemReady(pswp)
      if (!current) return
      await this.downloadImage(current.item, pswp)
    })

    if (this.isHandheldViewer() && this.canUseSystemShare()) {
      const shareButton = this.createActionButton(parent, ICONS.share, texts.share, () => {
        this.shareCurrentImage()
      })
      if (shareButton instanceof HTMLButtonElement) {
        this.shareButton = shareButton
        this.shareButton.disabled = true
        this.shareButton.classList.add('keepcape-image-share-button')
      }
    }

    this.createAsyncActionButton(parent, ICONS.copy, texts.copy, loadingTitle, async () => {
      const current = await this.ensureCurrentItemReady(pswp)
      if (!current) return
      await this.copyImage(current.item, pswp)
    })

    this.createActionButton(parent, ICONS.rotate, texts.rotate, () => {
      this.rotate(pswp, 90)
    })

    if (this.callbacks.onLocate) {
      this.locateButton = this.createActionButton(
        parent,
        ICONS.locate,
        texts.locate ?? 'Go to image location',
        () => {
          this.locateCurrent(pswp)
        },
      )
      this.locateButton.classList.add('keepcape-image-locate-button')
      this.resetLocateButtonState()
    }

    for (const action of this.callbacks.extraActions ?? []) {
      const button = this.createAsyncActionButton(
        parent,
        action.icon,
        action.title,
        loadingTitle,
        async () => {
          const current = await this.ensureCurrentItemReady(pswp)
          if (!current) return
          await action.onClick(current.item, current.index)
          this.syncExtraActionButton(action, current.item, current.index)
        },
      )
      this.extraActionButtons.set(action.id, button)
    }

    const closeButton = this.createActionButton(parent, ICONS.close, texts.close, () => {
      this.close()
    })
    closeButton.classList.add('keepcape-image-close-button')
  }

  private getCurrentItem = (pswp: PhotoSwipe) => {
    const byIndex = this.items[pswp.currIndex]
    if (byIndex) {
      return byIndex
    }
    const slideData = pswp.currSlide?.data as ImageSlideData | undefined
    const imageId = slideData?.imageId
    if (!imageId) return null
    return this.items.find((item) => item.id === imageId) ?? null
  }

  private ensureCurrentItemReady = async (pswp: PhotoSwipe) => {
    const index = pswp.currIndex
    await this.loadImage(index)
    const item = this.getCurrentItem(pswp) ?? this.items[index] ?? null
    if (!item) {
      return null
    }
    return { item, index }
  }

  private canLocateItem = (item: ImageViewerItem, index: number) => {
    if (!this.callbacks.onLocate) return false
    return this.callbacks.canLocate ? this.callbacks.canLocate(item, index) : true
  }

  private resetLocateButtonState = () => {
    if (!this.locateButton) return
    const pswp = this.lightbox?.pswp
    if (!pswp) {
      this.locateButton.style.display = 'none'
      return
    }
    const item = this.getCurrentItem(pswp)
    const index = pswp.currIndex
    if (!item || !this.canLocateItem(item, index)) {
      this.locateButton.style.display = 'none'
      return
    }
    this.locateButton.style.removeProperty('display')
  }

  private syncExtraActionButton = (
    action: NonNullable<ImageViewerCallbacks['extraActions']>[number],
    item: ImageViewerItem,
    index: number,
  ) => {
    const button = this.extraActionButtons.get(action.id)
    if (!button) {
      return
    }
    const icon = action.getIcon?.(item, index) ?? action.icon
    const title = action.getTitle?.(item, index) ?? action.title
    this.setButtonIconHtml(button, icon)
    button.dataset[DEFAULT_HTML_DATA_KEY] = icon
    button.dataset[DEFAULT_TITLE_DATA_KEY] = title
    button.title = title
  }

  private resetExtraActionState = () => {
    const pswp = this.lightbox?.pswp
    if (!pswp) return
    const item = this.getCurrentItem(pswp)
    const index = pswp.currIndex
    for (const action of this.callbacks.extraActions ?? []) {
      const button = this.extraActionButtons.get(action.id)
      if (!button) continue
      const visible = item ? (action.visible?.(item, index) ?? true) : false
      button.style.display = visible ? '' : 'none'
      if (item && visible) {
        this.syncExtraActionButton(action, item, index)
      }
    }
  }

  private locateCurrent = (pswp: PhotoSwipe) => {
    const index = pswp.currIndex
    const item = this.getCurrentItem(pswp) ?? this.items[index] ?? null
    if (!item || !this.callbacks.onLocate || !this.canLocateItem(item, index)) {
      return
    }
    const locate = this.callbacks.onLocate
    if (this.viewerOptions.closeOnLocate ?? true) {
      this.close()
    }
    void locate(item, index)
  }

  private getSlideRotationDegree = (pswp: PhotoSwipe) => {
    const img = pswp.currSlide?.content?.element as HTMLElement | undefined
    if (!img) return 0
    const degree = Number.parseInt(img.getAttribute('degree') ?? '0', 10)
    return Number.isNaN(degree) ? 0 : degree
  }

  private normalizeRotationDegree = (degree: number) => {
    const normalized = degree % 360
    return normalized < 0 ? normalized + 360 : normalized
  }

  private resolveExportSource = async (item: ImageViewerItem, rotationDegree: number) => {
    if (this.callbacks.exportSource) {
      return this.callbacks.exportSource(item, rotationDegree)
    }
    if (!item.src) {
      throw new Error('Image not found')
    }
    const normalizedDegree = this.normalizeRotationDegree(rotationDegree)
    const flipMatrix = getFlipOnlyMatrix(item.matrix)
    if (normalizedDegree === 0) {
      return {
        source: item.src,
        matrix: flipMatrix,
      }
    }
    const baseBlob = await getBlob(item.src, flipMatrix)
    return this.rotateBlobToCanvas(baseBlob.data, baseBlob.width, baseBlob.height, normalizedDegree)
  }

  private rotateBlobToCanvas = async (
    data: Blob,
    baseWidth: number,
    baseHeight: number,
    normalizedDegree: number,
  ) => {
    const isQuarterTurn = normalizedDegree === 90 || normalizedDegree === 270
    const canvas = createEl('canvas')
    canvas.width = isQuarterTurn ? baseHeight : baseWidth
    canvas.height = isQuarterTurn ? baseWidth : baseHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Canvas not supported')
    }
    const bitmap = await createImageBitmap(data)
    try {
      ctx.translate(canvas.width / 2, canvas.height / 2)
      ctx.rotate((normalizedDegree * Math.PI) / 180)
      ctx.drawImage(bitmap, -baseWidth / 2, -baseHeight / 2, baseWidth, baseHeight)
    } finally {
      bitmap.close()
    }
    return {
      source: canvas,
      matrix: undefined,
    }
  }

  private notifyError = (action: string) => {
    const template = this.callbacks.texts.error || 'Image action failed: {message}'
    this.callbacks.notifier?.error(template.replace('{message}', action))
    this.callbacks.onError?.(action)
  }

  private notifyLoadError = (index: number, error?: unknown) => {
    if (shouldNotifyImageLoadError(index, this.lightbox?.pswp?.currIndex, this.openingIndex)) {
      this.notifyError('load')
      return
    }
    if (error) {
      console.warn('[ImageViewer] neighbor image load failed', index, error)
    }
  }

  private downloadImage = async (item: ImageViewerItem, pswp: PhotoSwipe) => {
    try {
      const rotationDegree = this.getSlideRotationDegree(pswp)
      const { source, matrix } = await this.resolveExportSource(item, rotationDegree)
      const blobObject = await getBlob(source, matrix)
      const fileName = getFileName((item.fileName ?? item.src ?? 'image') + blobObject.extension)
      const saved = await this.callbacks.downloadFile(fileName, blobObject.data)
      if (saved === false) {
        return
      }
      this.callbacks.onDownloadSuccess?.()
    } catch {
      const message = this.callbacks.texts.saveFailed || 'Could not save.'
      this.callbacks.notifier?.error(message)
      this.callbacks.onError?.(message)
    }
  }

  private copyImage = async (item: ImageViewerItem, pswp: PhotoSwipe) => {
    try {
      const rotationDegree = this.getSlideRotationDegree(pswp)
      const { source, matrix } = await this.resolveExportSource(item, rotationDegree)
      await copyExportedImage(source, matrix)
      this.callbacks.notifier?.success(this.callbacks.texts.copied)
      this.callbacks.onCopySuccess?.()
    } catch {
      this.notifyError('copy')
    }
  }

  private refreshSlide = (index: number) => {
    if (!this.lightbox?.pswp) return
    this.skipChangePrepare = true
    try {
      this.lightbox.pswp.refreshSlideContent(index)
    } finally {
      this.skipChangePrepare = false
    }
  }

  private updateDataSource = (index: number, item: ImageViewerItem) => {
    if (!this.lightbox?.options?.dataSource) return
    const dataSource = this.lightbox.options.dataSource as ImageSlideData[]
    const next = this.buildImageSource(item)
    const current = dataSource[index]
    const unchanged =
      current?.imageId === next.imageId &&
      current?.src === next.src &&
      current?.width === next.width &&
      current?.height === next.height
    if (unchanged) {
      return
    }
    dataSource[index] = next
    const pswp = this.lightbox.pswp
    if (!pswp) {
      return
    }
    const isCurrent = pswp.currIndex === index
    const sizeChanged = current?.width !== next.width || current?.height !== next.height
    const srcChanged = current?.src !== next.src
    // Current slide is created after dataSource is filled; don't rebuild it
    // unless the real src arrived after a placeholder / empty slide.
    // Neighbor slides must refresh so PhotoSwipe actually loads the new src.
    if (isCurrent && !sizeChanged && !srcChanged) {
      return
    }
    if (isCurrent && this.applyCurrentSlideSource(pswp, next, sizeChanged)) {
      return
    }
    this.refreshSlide(index)
  }

  private applyCurrentSlideSource = (
    pswp: PhotoSwipe,
    next: ImageSlideData,
    sizeChanged: boolean,
  ) => {
    if (!next.src) {
      return false
    }
    const slide = pswp.currSlide
    const element = slide?.content?.element as HTMLImageElement | undefined
    if (!slide || !element || typeof element.src !== 'string') {
      return false
    }
    const data = slide.data as ImageSlideData
    data.src = next.src
    if (next.width) {
      data.width = next.width
    }
    if (next.height) {
      data.height = next.height
    }
    if (element.src !== next.src) {
      element.src = next.src
    }
    if (sizeChanged) {
      pswp.updateSize(true)
    }
    this.settleMainScroll()
    return true
  }

  private warmImage = async (src: string) => {
    if (!src || typeof Image === 'undefined') return
    const image = new Image()
    image.src = src
    if (!image.decode) return
    try {
      await image.decode()
    } catch {
      // ignore decode failures; PhotoSwipe will retry
    }
  }

  private indexOfItem = (item: ImageViewerItem) =>
    this.items.findIndex((entry) => entry.id === item.id)

  private loadImageCore = async (item: ImageViewerItem) => {
    const generation = this.loadGeneration
    const initialIndex = this.indexOfItem(item)
    if (initialIndex < 0) return

    this.forgetUnusableSrc(item)
    if (this.isReusableSrc(item.src) && item.width && item.height) {
      const latestIndex = this.indexOfItem(item)
      if (latestIndex < 0) return
      this.updateDataSource(latestIndex, item)
      if (this.lightbox?.pswp?.currIndex !== latestIndex) {
        await this.warmImage(item.src)
      }
      return
    }

    try {
      const previousSrc = item.src
      const prepared = await this.callbacks.prepare(item, initialIndex)
      if (generation !== this.loadGeneration) return
      const latestIndex = this.indexOfItem(item)
      if (latestIndex < 0) return
      if (!prepared.src || !prepared.width || !prepared.height) {
        this.notifyLoadError(latestIndex)
        return
      }
      item.src = prepared.src
      item.width = prepared.width
      item.height = prepared.height
      if (prepared.src.startsWith('blob:') && prepared.src !== previousSrc) {
        this.ownedBlobUrls.add(prepared.src)
        this.revokedBlobUrls.delete(prepared.src)
      }
      this.updateDataSource(latestIndex, item)
      if (this.lightbox?.pswp?.currIndex !== latestIndex) {
        await this.warmImage(prepared.src)
      }
    } catch (error) {
      if (generation !== this.loadGeneration) return
      const latestIndex = this.indexOfItem(item)
      if (latestIndex < 0) return
      this.notifyLoadError(latestIndex, error)
    }
  }

  private loadImage = async (index: number) => {
    const item = this.items[index]
    if (!item) return
    const existing = this.loadPromises.get(item.id)
    if (existing) {
      await existing
      return
    }
    const task = this.loadImageCore(item).finally(() => {
      this.loadPromises.delete(item.id)
    })
    this.loadPromises.set(item.id, task)
    await task
  }

  private isPlaceholderSrc = (src: string) => this.viewerOptions.isPlaceholderSrc?.(src) === true

  private isReusableSrc = (src: string | undefined): src is string => {
    if (!src || this.isPlaceholderSrc(src) || this.revokedBlobUrls.has(src)) {
      return false
    }
    if (src.startsWith('blob:')) {
      return this.ownedBlobUrls.has(src)
    }
    return true
  }

  private forgetUnusableSrc = (item: ImageViewerItem) => {
    if (!this.isReusableSrc(item.src)) {
      item.src = undefined
    }
  }

  private forgetRevokedSrc = (item: ImageViewerItem) => {
    this.forgetUnusableSrc(item)
  }

  private clearDataSourceSrc = (index: number) => {
    const dataSource = this.lightbox?.options?.dataSource as ImageSlideData[] | undefined
    const current = dataSource?.[index]
    if (!current) {
      return
    }
    dataSource[index] = {
      ...current,
      src: undefined,
    }
  }

  private disposeImage = (index: number) => {
    const item = this.items[index]
    if (!item?.src || !this.ownedBlobUrls.has(item.src)) {
      return
    }
    const src = item.src
    URL.revokeObjectURL(src)
    this.ownedBlobUrls.delete(src)
    this.revokedBlobUrls.add(src)
    item.src = undefined
    item.width = undefined
    item.height = undefined
    this.clearDataSourceSrc(index)
    this.callbacks.onRevokeSrc?.(src)
  }

  private disposeDistantImages = (keepIndex: number) => {
    const total = this.items.length
    if (total == 0) {
      return
    }
    const keepIndexes = new Set<number>()
    if (keepIndex >= 0) {
      const distance = Math.min(this.disposeDistance, total)
      keepIndexes.add(keepIndex)
      for (let offset = 1; offset < distance; offset++) {
        keepIndexes.add((keepIndex - offset + total) % total)
        keepIndexes.add((keepIndex + offset) % total)
      }
    }
    for (let i = 0; i < total; i++) {
      if (keepIndex < 0 || !keepIndexes.has(i)) {
        this.disposeImage(i)
      }
    }
  }

  private prepareImage = async (index: number) => {
    const item = this.items[index]
    if (!item) return
    const generation = this.loadGeneration
    await this.loadImage(index)
    if (generation !== this.loadGeneration) return
    const loadedIndex = this.indexOfItem(item)
    if (loadedIndex < 0) return
    await this.loadNeighbors(loadedIndex)
    if (generation !== this.loadGeneration) return
    const keepIndex = this.indexOfItem(item)
    if (keepIndex < 0) return
    try {
      this.disposeDistantImages(keepIndex)
    } catch {
      // ignore
    }
  }

  private getNeighborIndexes = (index: number) => {
    const radius = this.preloadRadius
    const total = this.items.length
    if (total <= 1) return []
    const neighborIndexes = new Set<number>()
    for (let i = 1; i <= radius; i++) {
      const previousIndex = (index - i + total) % total
      const nextIndex = (index + i) % total
      if (previousIndex !== index) {
        neighborIndexes.add(previousIndex)
      }
      if (nextIndex !== index) {
        neighborIndexes.add(nextIndex)
      }
    }
    return [...neighborIndexes]
  }

  private loadNeighbors = async (index: number) => {
    const neighborIndexes = this.getNeighborIndexes(index)
    await Promise.all(neighborIndexes.map((neighborIndex) => this.loadImage(neighborIndex)))
  }

  private rotate = (pswp: PhotoSwipe, degree: number) => {
    const currSlide = pswp.currSlide
    if (!currSlide?.isActive || currSlide.content?.state !== 'loaded') return

    const img = currSlide.content.element as HTMLElement
    let existDegree = Number.parseInt(img.getAttribute('degree') ?? '0', 10)
    if (Number.isNaN(existDegree)) {
      existDegree = 0
    }

    degree = existDegree + degree
    img.setAttribute('degree', degree.toString())
    img.setAttribute(AnimationClassName, 'rotate-image-animation')
    img.addEventListener('transitionend', this.removeElementAnimation, { once: true })
    img.classList.add('rotate-image-animation')

    const h =
      degree % 180 === 0
        ? currSlide.content.displayedImageHeight
        : currSlide.content.displayedImageWidth
    const w =
      degree % 180 === 0
        ? currSlide.content.displayedImageWidth
        : currSlide.content.displayedImageHeight

    let scalePercentage = 1
    if (h > currSlide.panAreaSize.y) {
      scalePercentage = currSlide.panAreaSize.y / h
    } else if (w > currSlide.panAreaSize.x) {
      scalePercentage = currSlide.panAreaSize.x / w
    }

    const scale = degree === 180 ? '' : ` scale(${scalePercentage})`
    const flipTransform = img.dataset.pdfFlipTransform ?? ''
    img.style.transform = `${flipTransform} rotate(${degree}deg)${scale}`.trim()
    this.scheduleSharePrepare(pswp)
  }

  private removeElementAnimation = (event: TransitionEvent) => {
    const className = (event.currentTarget as Element).getAttribute(AnimationClassName)
    if (!isNullOrWhiteSpace(className)) {
      ;(event.currentTarget as Element).classList.remove(className)
    }
  }

  private beforePointerMove = () => {
    const iframes = document.getElementsByTagName('iframe')
    for (let i = 0; i < iframes.length; i++) {
      iframes[i].classList.add('keepcape-iframe-no-pointer-events')
    }
  }

  private afterPointerMove = () => {
    const iframes = document.getElementsByTagName('iframe')
    for (let i = 0; i < iframes.length; i++) {
      iframes[i].classList.remove('keepcape-iframe-no-pointer-events')
    }
  }

  isOpen = () => !!this.lightbox?.pswp?.isOpen

  close = () => {
    this.lightbox?.pswp?.close()
  }

  private compareSortKey = (left: ImageViewerItem, right: ImageViewerItem) => {
    const leftKey = left.sortKey
    const rightKey = right.sortKey
    if (!leftKey && !rightKey) return 0
    if (!leftKey) return 1
    if (!rightKey) return -1
    if (leftKey[0] !== rightKey[0]) return leftKey[0] - rightKey[0]
    return leftKey[1] - rightKey[1]
  }

  private isGalleryMoving = () => {
    const pswp = this.lightbox?.pswp
    if (!pswp) return false
    return pswp.gestures.isDragging || pswp.mainScroll.isShifted()
  }

  private cancelFlush = () => {
    if (!this.flushFrame) return
    cancelAnimationFrame(this.flushFrame)
    this.flushFrame = 0
  }

  private scheduleFlushPendingItems = () => {
    if (this.flushFrame || this.pendingItems.length === 0) return
    const tick = () => {
      this.flushFrame = 0
      if (this.pendingItems.length === 0) return
      if (this.isGalleryMoving()) {
        this.flushFrame = requestAnimationFrame(tick)
        return
      }
      this.flushPendingItems()
    }
    this.flushFrame = requestAnimationFrame(tick)
  }

  private flushPendingItems = () => {
    if (this.isMerging || this.pendingItems.length === 0 || this.isGalleryMoving()) return
    const items = this.pendingItems.splice(0, this.pendingItems.length)
    this.isMerging = true
    try {
      this.mergeItems(items)
    } finally {
      this.isMerging = false
    }
  }

  private slideImageId = (slide: { data?: unknown } | undefined) =>
    (slide?.data as ImageSlideData | undefined)?.imageId

  private pinAnchorSlide = () => {
    const pswp = this.lightbox?.pswp
    const anchorId = this.anchorImageId
    if (!pswp || !anchorId) return
    const index = this.items.findIndex((item) => item.id === anchorId)
    if (index < 0) return
    pswp.options.index = index
    pswp.currIndex = index
    pswp.potentialIndex = index
  }

  private syncNeighborHolder = (
    pswp: PhotoSwipe,
    holder: PhotoSwipe['mainScroll']['itemHolders'][number] | undefined,
    index: number,
  ) => {
    if (!holder || holder.slide === pswp.currSlide) return
    const resolvedIndex = pswp.canLoop() ? pswp.getLoopedIndex(index) : index
    const expectedId =
      resolvedIndex >= 0 && resolvedIndex < this.items.length
        ? this.items[resolvedIndex]?.id
        : undefined
    const actualId = this.slideImageId(holder.slide)
    if (expectedId && actualId === expectedId && holder.slide) {
      holder.slide.index = resolvedIndex
      holder.slide.content.index = resolvedIndex
      return
    }
    pswp.setContent(holder, resolvedIndex, true)
  }

  private realignOpenSlide = (newIndex: number) => {
    const pswp = this.lightbox?.pswp
    if (!pswp?.currSlide) return

    const indexById = new Map(this.items.map((item, index) => [item.id, index]))
    for (const content of pswp.contentLoader._cachedItems) {
      const imageId = (content.data as ImageSlideData).imageId
      const nextIndex = imageId ? indexById.get(imageId) : undefined
      if (nextIndex == null) continue
      content.index = nextIndex
    }

    const holders = pswp.mainScroll.itemHolders
    const currentHolder = holders.find((holder) => holder.slide === pswp.currSlide) ?? holders[1]
    const targetId = this.items[newIndex]?.id
    pswp.currIndex = newIndex
    pswp.potentialIndex = newIndex
    if (currentHolder && this.slideImageId(currentHolder.slide) !== targetId) {
      pswp.setContent(currentHolder, newIndex, true)
    } else if (currentHolder?.slide) {
      currentHolder.slide.index = newIndex
      currentHolder.slide.content.index = newIndex
    }
    this.syncNeighborHolder(pswp, holders[0], newIndex - 1)
    this.syncNeighborHolder(pswp, holders[2], newIndex + 1)

    this.skipChangePrepare = true
    try {
      pswp.dispatch('change')
    } finally {
      this.skipChangePrepare = false
    }
  }

  private mergeItems = (incoming: ImageViewerItem[]) => {
    if (!this.lightbox?.options?.dataSource) return
    const dataSource = this.lightbox.options.dataSource as ImageSlideData[]
    const existingIds = new Set(this.items.map((item) => item.id))
    const fresh: ImageViewerItem[] = []
    for (const item of incoming) {
      if (existingIds.has(item.id)) continue
      existingIds.add(item.id)
      this.forgetUnusableSrc(item)
      fresh.push(item)
    }
    if (fresh.length === 0) return

    const pswp = this.lightbox.pswp
    const oldIndex = pswp?.currIndex ?? this.openingIndex ?? 0
    const visibleId = this.slideImageId(pswp?.currSlide)
    const anchorId = this.anchorImageId
    const anchoredId =
      anchorId && this.items.some((item) => item.id === anchorId) ? anchorId : undefined
    const currentId =
      anchoredId ??
      (visibleId && this.items.some((item) => item.id === visibleId) ? visibleId : undefined) ??
      this.items[oldIndex]?.id
    const openingId =
      this.openingIndex != null ? this.items[this.openingIndex]?.id : undefined
    const sortedFresh = [...fresh].sort(this.compareSortKey)
    const merged: ImageViewerItem[] = []
    const mergedSlides: ImageSlideData[] = []
    let existingIndex = 0
    let freshIndex = 0
    while (existingIndex < this.items.length || freshIndex < sortedFresh.length) {
      const takeFresh =
        freshIndex < sortedFresh.length &&
        (existingIndex >= this.items.length ||
          this.compareSortKey(sortedFresh[freshIndex], this.items[existingIndex]) < 0)
      if (takeFresh) {
        const item = sortedFresh[freshIndex]
        merged.push(item)
        mergedSlides.push(this.buildInitialSlideData(item))
        freshIndex += 1
      } else {
        merged.push(this.items[existingIndex])
        mergedSlides.push(
          dataSource[existingIndex] ?? this.buildInitialSlideData(this.items[existingIndex]),
        )
        existingIndex += 1
      }
    }

    this.items = merged
    dataSource.splice(0, dataSource.length, ...mergedSlides)

    const found = currentId ? merged.findIndex((item) => item.id === currentId) : -1
    const newIndex =
      found >= 0 ? found : Math.max(0, Math.min(oldIndex, Math.max(0, merged.length - 1)))
    if (openingId) {
      const nextOpening = merged.findIndex((item) => item.id === openingId)
      if (nextOpening >= 0) {
        this.openingIndex = nextOpening
      }
    }
    this.lightbox.options.index = newIndex

    this.realignOpenSlide(newIndex)
    this.updateArrowVisibility()
    if (pswp) {
      void this.loadNeighbors(newIndex)
    }
  }

  appendItems = (items: ImageViewerItem[]) => {
    if (!this.lightbox?.options?.dataSource || items.length === 0) return
    this.pendingItems.push(...items)
    if (this.isGalleryMoving()) {
      this.scheduleFlushPendingItems()
      return
    }
    this.flushPendingItems()
  }

  async show(items: ImageViewerItem[], index = 0): Promise<void> {
    if (!this.lightbox) {
      await this.initialize()
    }
    if (!this.lightbox) return

    this.loadGeneration += 1
    this.loadPromises.clear()
    this.pendingItems = []
    this.cancelFlush()
    this.disposeDistantImages(-1)
    this.items = items.slice()
    for (const item of this.items) {
      this.forgetUnusableSrc(item)
    }

    if (!this.lightbox.options.dataSource) {
      this.lightbox.options.dataSource = []
    }
    const dataSource = this.lightbox.options.dataSource as ImageSlideData[]
    dataSource.splice(0, dataSource.length, ...this.items.map((item) => this.buildInitialSlideData(item)))

    const requestedId =
      this.items[Math.max(0, Math.min(index, Math.max(0, this.items.length - 1)))]?.id
    this.anchorImageId = requestedId
    this.anchorCommitted = false
    const resolveIndex = () => {
      if (!this.items.length || !requestedId) return 0
      const found = this.items.findIndex((item) => item.id === requestedId)
      return found >= 0 ? found : 0
    }
    let startIndex = resolveIndex()
    this.openingIndex = startIndex
    this.lightbox.options.preload = [0, 0]
    await this.loadImage(startIndex)
    startIndex = resolveIndex()
    this.openingIndex = startIndex
    if (this.viewerOptions.awaitNeighborsBeforeOpen) {
      await this.loadNeighbors(startIndex)
      startIndex = resolveIndex()
      this.openingIndex = startIndex
    }

    await this.injectStyles()
    if (!this.lightbox) return

    if (this.lightbox.pswp?.isOpen) {
      this.lightbox.pswp.goTo(startIndex)
    } else {
      this.lightbox.loadAndOpen(startIndex)
    }

    void this.loadNeighbors(startIndex)
    try {
      this.disposeDistantImages(startIndex)
    } catch {
      // ignore
    }
    this.updateArrowVisibility()
  }

  async dispose(): Promise<void> {
    this.loadGeneration += 1
    this.loadPromises.clear()
    this.pendingItems = []
    this.cancelFlush()
    this.openingIndex = undefined
    this.anchorImageId = undefined
    this.anchorCommitted = false
    this.disposeDistantImages(-1)
    this.cancelLayoutFrame()
    window.removeEventListener('resize', this.onWindowResize)
    this.unsubscribeCaptionInset?.()
    this.unsubscribeCaptionInset = undefined
    this.resizeObserver.disconnect()
    if (this.lightbox) {
      this.lightbox.destroy()
      this.lightbox = null
    }
    this.removeStyles()
    this.items = []
    this.locateButton = null
    this.extraActionButtons.clear()
    this.initialized = false
  }
}
