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

export type BeginNetdiskOauthDeps = {
  /** Native hosts open consent in an in-app WebView and must not reserve a blank window. */
  usesEmbeddedOauth?: boolean
  open?: () => Window | null
}

/** Open the blank auth window in the click turn, before any await. */
export const beginNetdiskOauth = (deps: BeginNetdiskOauthDeps = {}) => {
  releaseUnusedOauthPopup()
  if (deps.usesEmbeddedOauth) {
    return
  }
  reserved = { window: (deps.open ?? defaultOpen)() }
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
