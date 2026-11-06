import { getHostContext, hasHostContext } from '@/hostContext'

type ReservedPopup = {
  window: Window | null
}

let reserved: ReservedPopup | undefined

const defaultOpen = () => {
  if (typeof window === 'undefined') {
    return null
  }
  return window.open('about:blank')
}

/** Open the blank auth window in the click turn, before any await. Native hosts use the in-app WebView instead. */
export const beginNetdiskOauth = (open: () => Window | null = defaultOpen) => {
  releaseUnusedOauthPopup()
  if (hasHostContext() && getHostContext().usesEmbeddedOauth) {
    return
  }
  reserved = { window: open() }
}

/** The window reserved by the click, or undefined when this attempt did not reserve one. */
export const takeReservedOauthPopup = () => {
  const current = reserved
  reserved = undefined
  return current?.window
}

export const hasReservedOauthPopup = () => reserved !== undefined

/** Close a blank window that never became an authorization page. */
export const releaseUnusedOauthPopup = () => {
  const current = reserved
  reserved = undefined
  current?.window?.close()
}

export const watchOauthPopupClosed = (target: Window, onClose: () => void) => {
  if (typeof window === 'undefined') {
    return () => undefined
  }
  const timer = window.setInterval(() => {
    if (target.closed) {
      window.clearInterval(timer)
      onClose()
    }
  }, 400)
  return () => window.clearInterval(timer)
}
