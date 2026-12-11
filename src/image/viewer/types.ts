import type { INotifier, SimpleMatrix } from '@foxycape/core/kernal'

export type ImageViewerItem = {
  id: string
  src?: string
  width?: number
  height?: number
  matrix?: SimpleMatrix
  fileName?: string
  scaledWidth?: number
  scaledHeight?: number
  /** Reading order: [document or page index, index within that document]. */
  sortKey?: readonly [number, number]
}

export type ImageViewerResolveResult = {
  src: string
  width: number
  height: number
}

export type ImageViewerExportSource = {
  source: CanvasImageSource | string
  matrix?: SimpleMatrix
}

export type ImageViewerTexts = {
  copy: string
  download: string
  share: string
  rotate: string
  close: string
  loading: string
  copied: string
  downloaded: string
  more: string
  hideToolbar: string
  locate?: string
  /** Supports `{message}` placeholder for action name. */
  error: string
  saveFailed?: string
}

export type ImageViewerAction = {
  id: string
  title: string
  icon: string
  onClick: (item: ImageViewerItem, index: number) => void | Promise<void>
  visible?: (item: ImageViewerItem, index: number) => boolean
  getTitle?: (item: ImageViewerItem, index: number) => string
  getIcon?: (item: ImageViewerItem, index: number) => string
}

export type ImageViewerCallbacks = {
  texts: ImageViewerTexts
  prepare: (item: ImageViewerItem, index: number) => Promise<ImageViewerResolveResult>
  exportSource?: (
    item: ImageViewerItem,
    rotationDegree: number,
  ) => Promise<ImageViewerExportSource>
  downloadFile: (fileName: string, blob: Blob) => Promise<void | boolean>
  onLocate?: (item: ImageViewerItem, index: number) => void | Promise<void>
  canLocate?: (item: ImageViewerItem, index: number) => boolean
  onIndexChange?: (index: number, item: ImageViewerItem) => void
  onClose?: () => void
  onRevokeSrc?: (src: string) => void
  extraActions?: ImageViewerAction[]
  notifier?: INotifier
  onCopySuccess?: () => void
  onDownloadSuccess?: () => void
  onError?: (message: string) => void
}

export type ImageViewerShare = {
  share: (data: Blob, fileName: string) => Promise<void>
  prepareShare?: (data: Blob, fileName: string) => Promise<void>
}

export type ImageViewerHistoryTarget = {
  closed?: boolean
  layer?: string
}

export type ImageViewerHistoryBridge = {
  shouldTrack: () => boolean
  pushState: (target: ImageViewerHistoryTarget, close: () => void) => void
  back: (target: ImageViewerHistoryTarget) => void
}

export type ImageViewerOptions = {
  zIndex?: number
  closeOnBgClick?: boolean
  clickToCloseNonZoomable?: boolean
  closeOnVerticalDrag?: boolean
  fullscreen?: boolean
  historyBridge?: ImageViewerHistoryBridge
  preloadRadius?: number
  disposeDistance?: number
  closeOnLocate?: boolean
  isPlaceholderSrc?: (src: string) => boolean
  /** When true, resolve neighbor images before PhotoSwipe opens (HTML). PDF should leave this false. */
  awaitNeighborsBeforeOpen?: boolean
}
