import { createRequire } from 'node:module'
import type { BrowserWindow } from 'electron'
import type { CaptionSide } from '@/window/IAppWindow'

type TrafficLightsAddon = {
  place: (handle: Buffer) => void
  captionSide: (handle: Buffer) => string
}

const requireAddon = createRequire(__filename)

let addon: TrafficLightsAddon | null | undefined

const loadAddon = (): TrafficLightsAddon | null => {
  if (addon !== undefined) {
    return addon
  }
  if (process.platform !== 'darwin') {
    addon = null
    return null
  }
  try {
    addon = requireAddon('keepcape-traffic-lights') as TrafficLightsAddon
  } catch (error) {
    addon = null
    console.warn('keepcape-traffic-lights is unavailable', error)
  }
  return addon
}

export const captionSideOf = (window: BrowserWindow): CaptionSide => {
  const native = loadAddon()
  if (!native || window.isDestroyed()) {
    return 'left'
  }
  try {
    return native.captionSide(window.getNativeWindowHandle()) === 'right' ? 'right' : 'left'
  } catch (error) {
    console.warn('failed to read the window caption side', error)
    return 'left'
  }
}

export const placeTrafficLights = (window: BrowserWindow) => {
  const native = loadAddon()
  if (!native || window.isDestroyed() || window.isFullScreen()) {
    return
  }
  try {
    native.place(window.getNativeWindowHandle())
  } catch (error) {
    console.warn('failed to place traffic lights', error)
  }
}

const placeAfterAppKitReset = (window: BrowserWindow) => {
  placeTrafficLights(window)
  setTimeout(() => placeTrafficLights(window), 0)
}

export const installTrafficLights = (window: BrowserWindow) => {
  if (process.platform !== 'darwin') {
    return
  }
  const place = () => placeTrafficLights(window)
  place()
  window.on('resize', place)
  window.on('ready-to-show', () => placeAfterAppKitReset(window))
  window.on('leave-full-screen', () => placeAfterAppKitReset(window))
  window.on('focus', () => placeAfterAppKitReset(window))
}
