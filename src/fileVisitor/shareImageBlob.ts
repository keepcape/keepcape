import { canShareImageFile } from '@/services/share/card/exportShareCard'

/** Start a file share without awaiting anything first. */
export const shareImageBlob = (data: Blob, fileName: string): Promise<void> => {
  const file = new File([data], fileName, { type: data.type || 'image/png' })
  if (typeof navigator === 'undefined' || !navigator.share || !canShareImageFile(navigator, file)) {
    return Promise.reject(new Error('Sharing files is not available'))
  }
  return navigator.share({ files: [file], title: 'Keepcape' })
}
