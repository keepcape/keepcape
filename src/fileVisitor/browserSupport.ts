import { BrowserCapabilities } from '@foxycape/core/kernal'

export const supportFilePicker = () => BrowserCapabilities.supportShowOpenFilePicker()

let isSupportOPFS: boolean | undefined

/**
 * Whether Origin Private File System (`navigator.storage.getDirectory`) is available.
 */
export const supportOPFS = () => {
  if (isSupportOPFS !== undefined) {
    return isSupportOPFS
  }
  isSupportOPFS =
    typeof navigator !== 'undefined' &&
    'storage' in navigator &&
    typeof navigator.storage?.getDirectory === 'function'
  return isSupportOPFS
}

/** Test-only: reset the cached OPFS capability flag. */
export const resetOpfsSupportCache = () => {
  isSupportOPFS = undefined
}
