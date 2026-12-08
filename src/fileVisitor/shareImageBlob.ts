type ShareFileNavigator = {
  share?: (data: ShareData) => Promise<void>
  canShare?: (data?: ShareData) => boolean
}

export const canShareImageFile = (nav: ShareFileNavigator, file: File) => {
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

/** Start a file share without awaiting anything first. */
export const shareImageBlob = (data: Blob, fileName: string): Promise<void> => {
  const file = new File([data], fileName, { type: data.type || 'image/png' })
  if (typeof navigator === 'undefined' || !navigator.share || !canShareImageFile(navigator, file)) {
    return Promise.reject(new Error('Sharing files is not available'))
  }
  return navigator.share({ files: [file], title: 'Keepcape' })
}
