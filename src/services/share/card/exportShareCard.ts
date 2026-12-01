import { domToBlob } from 'modern-screenshot'

export type ShareImageOutcome = 'shared' | 'copied' | 'downloaded' | 'cancelled'

type ShareNavigator = {
  share?: (data: ShareData) => Promise<void>
  canShare?: (data?: ShareData) => boolean
  clipboard?: {
    write?: (items: ClipboardItem[]) => Promise<void>
  }
}

export const SHARE_CARD_EXPORT_WIDTH = 1080

export const captureShareCard = async (node: HTMLElement, scale = 1): Promise<Blob> => {
  if (typeof document !== 'undefined' && document.fonts?.ready) {
    await document.fonts.ready
  }
  return domToBlob(node, {
    scale,
    width: node.offsetWidth,
    height: node.offsetHeight,
    backgroundColor: null,
  })
}

export const canShareImageFile = (nav: ShareNavigator, file: File) => {
  if (typeof nav.share !== 'function') {
    return false
  }
  if (typeof nav.canShare !== 'function') {
    return true
  }
  try {
    return nav.canShare({ files: [file] })
  } catch {
    return false
  }
}

const copyImageBlob = async (blob: Blob, nav: ShareNavigator) => {
  if (!nav.clipboard?.write || typeof ClipboardItem === 'undefined') {
    return false
  }
  await nav.clipboard.write([new ClipboardItem({ 'image/png': blob })])
  return true
}

const downloadImageBlob = (blob: Blob, doc: Document) => {
  const url = URL.createObjectURL(blob)
  const link = doc.createElement('a')
  link.href = url
  link.download = 'keepcape.png'
  link.click()
  URL.revokeObjectURL(url)
}

export const copyShareCard = async (
  blob: Blob,
  nav: ShareNavigator = navigator,
  doc: Document = document,
): Promise<Extract<ShareImageOutcome, 'copied' | 'downloaded'>> => {
  try {
    if (await copyImageBlob(blob, nav)) {
      return 'copied'
    }
  } catch {
    // fall through to a file download
  }
  downloadImageBlob(blob, doc)
  return 'downloaded'
}

export const shareOrCopyCard = async (
  blob: Blob,
  nav: ShareNavigator = navigator,
  doc: Document = document,
): Promise<ShareImageOutcome> => {
  const file = new File([blob], 'keepcape.png', { type: 'image/png' })
  if (canShareImageFile(nav, file) && nav.share) {
    try {
      await nav.share({ files: [file], title: 'Keepcape' })
      return 'shared'
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        return 'cancelled'
      }
    }
  }
  try {
    if (await copyImageBlob(blob, nav)) {
      return 'copied'
    }
  } catch {
    // fall through to a file download
  }
  downloadImageBlob(blob, doc)
  return 'downloaded'
}
