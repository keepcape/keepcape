const RESIZING_CLASS = 'is-resizing'

let lockCount = 0
const listeners = new Set<(isLocked: boolean) => void>()

const notifyLock = (isLocked: boolean) => {
  for (const listener of listeners) {
    listener(isLocked)
  }
}

export const isOverlayPointerLocked = () => lockCount > 0

export const subscribeOverlayPointerLock = (listener: (isLocked: boolean) => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const beginOverlayPointerLock = () => {
  lockCount += 1
  if (lockCount === 1) {
    document.documentElement.classList.add(RESIZING_CLASS)
    notifyLock(true)
  }
}

export const endOverlayPointerLock = () => {
  lockCount = Math.max(0, lockCount - 1)
  if (lockCount === 0) {
    document.documentElement.classList.remove(RESIZING_CLASS)
    notifyLock(false)
  }
}
