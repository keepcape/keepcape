import type { IDevice } from '@foxycape/core/kernal'

const NATIVE_SHELF_OS = new Set(['ios', 'ipados', 'android', 'harmony', 'harmonyos'])

export type ShelfHeaderDevice = Pick<IDevice, 'getHostType' | 'getOS'>

export const isNativeShelfHost = (device?: ShelfHeaderDevice) => {
  if (!device || device.getHostType() !== 'native') {
    return false
  }
  const os = device.getOS(true)?.toLowerCase().replace(/\s/g, '') ?? ''
  return NATIVE_SHELF_OS.has(os)
}

export const readShelfViewportWidth = () => {
  if (typeof window === 'undefined') {
    return 0
  }
  return window.visualViewport?.width ?? window.innerWidth
}

/** Bar height plus the top safe inset, so the glass reaches the status bar. */
export const shelfHeaderBlockHeight = (isNativeShelf: boolean) =>
  `calc(${isNativeShelf ? '3.25rem' : '3rem'} + var(--safe-t))`
