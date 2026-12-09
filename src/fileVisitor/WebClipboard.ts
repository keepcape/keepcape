import { copyToClipboard } from '@/lib/clipboard'
import type { IClipboard } from './IClipboard'

/** Web Clipboard API. Image writes require `ClipboardItem` (PNG). */
export class WebClipboard implements IClipboard {
  writeText = async (text: string) => {
    const copied = await copyToClipboard(text)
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
}
