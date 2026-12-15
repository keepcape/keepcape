import type { IClipboard } from './IClipboard'

/** Web Clipboard API. Image writes require `ClipboardItem` (PNG). */
export class WebClipboard implements IClipboard {
  writeText = async (text: string, doc?: Document) => {
    const copied = await this.copyToClipboard(text, doc)
    if (!copied) {
      throw new Error('Unable to copy text')
    }
  }

  writeImage = async (data: Blob) => {
    if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
      throw new Error('Unsupport copy image to clipboard.')
    }
    const mimeType = data.type || 'image/png'
    await navigator.clipboard.write([new ClipboardItem({ [mimeType]: data })])
  }

  supportsImageType = (mimeType: string) => {
    const clipboardItem = globalThis.ClipboardItem as
      | { supports?: (type: string) => boolean }
      | undefined
    if (!clipboardItem || typeof clipboardItem.supports !== 'function') {
      return mimeType === 'image/png'
    }
    try {
      return clipboardItem.supports(mimeType)
    } catch {
      return mimeType === 'image/png'
    }
  }

  private copyToClipboard = async (text: string, doc: Document = document): Promise<boolean> => {
    if (!text) {
      return false
    }
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      const body = doc.body
      if (!body) {
        return false
      }
      const textarea = doc.createElement('textarea')
      textarea.value = text
      textarea.setAttribute('readonly', '')
      textarea.style.position = 'fixed'
      textarea.style.left = '-9999px'
      body.appendChild(textarea)
      textarea.focus({ preventScroll: true })
      textarea.select()
      try {
        try {
          await navigator.clipboard.writeText(text)
          return true
        } catch {
          return doc.execCommand('copy')
        }
      } finally {
        textarea.remove()
      }
    }
  }
}
