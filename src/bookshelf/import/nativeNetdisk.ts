import type { IDevice } from '@foxycape/core/kernal'

export type NativeHostDevice = Pick<IDevice, 'getHostType'>

/** Desktop and mobile apps. A browser page stays on `web`. */
export const isNativeHost = (device?: NativeHostDevice) => device?.getHostType() === 'native'

/** Turns on the host HTTP client. Omitted on the web, where the page `fetch` stays in use. */
export const nativeNetdiskOptions = (device?: NativeHostDevice) =>
  isNativeHost(device) ? { requireCORSProxy: true as const } : {}

export const abortControllerFrom = (signal?: AbortSignal) => {
  if (!signal) {
    return undefined
  }
  const controller = new AbortController()
  if (signal.aborted) {
    controller.abort()
    return controller
  }
  signal.addEventListener('abort', () => controller.abort(), { once: true })
  return controller
}
