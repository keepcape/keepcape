import { convertArrayBufferToBase64 } from '@foxycape/core/kernal/common/buffer'
import { WebClipboard } from '@/fileVisitor'
import { callHarmony } from './HarmonyBridge'

/** Image copies go through the Harmony pasteboard. Text stays on the WebView clipboard. */
export class HarmonyClipboard extends WebClipboard {
  override writeImage = async (data: Blob) => {
    const mimeType = data.type || 'image/png'
    const base64 = await convertArrayBufferToBase64(await data.arrayBuffer(), false, {
      type: mimeType,
    })
    if (!base64) {
      throw new Error('Unable to encode image for clipboard')
    }
    await callHarmony('copyImage', { data: base64, mimeType })
  }

  override supportsImageType = (mimeType: string) =>
    mimeType === 'image/jpeg' || mimeType === 'image/png'
}
