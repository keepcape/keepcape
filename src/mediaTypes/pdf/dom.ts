type CreateElOptions = {
  cls?: string
  text?: string
  attr?: Record<string, string>
}

export const createEl = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options?: CreateElOptions,
): HTMLElementTagNameMap[K] => {
  const el = document.createElement(tag)
  if (options?.cls) {
    el.className = options.cls
  }
  if (options?.text) {
    el.textContent = options.text
  }
  if (options?.attr) {
    for (const [key, value] of Object.entries(options.attr)) {
      el.setAttribute(key, value)
    }
  }
  return el
}

export const createDiv = (options?: CreateElOptions) => createEl('div', options)

export const appendEl = <K extends keyof HTMLElementTagNameMap>(
  parent: HTMLElement,
  tag: K,
  options?: CreateElOptions,
): HTMLElementTagNameMap[K] => {
  const child = createEl(tag, options)
  parent.appendChild(child)
  return child
}

export const emptyEl = (el: HTMLElement) => {
  el.replaceChildren()
}

export const setCssStyles = (el: HTMLElement, styles: Record<string, string>) => {
  Object.assign(el.style, styles)
}

export const setSvgIcon = (el: HTMLElement, svg: string) => {
  emptyEl(el)
  el.insertAdjacentHTML('afterbegin', svg)
}

const NOTICE_ID = 'keepcape-pdf-notice'
let noticeTimer: number | null = null

export const showNotice = (message: string, tone: 'info' | 'error' = 'info') => {
  if (typeof document === 'undefined' || !message) {
    return
  }
  const existing = document.getElementById(NOTICE_ID)
  existing?.remove()
  if (noticeTimer) {
    window.clearTimeout(noticeTimer)
    noticeTimer = null
  }
  const el = createDiv({
    cls: 'keepcape-pdf-notice',
    attr: { id: NOTICE_ID, role: 'status', 'aria-live': 'polite' },
    text: message,
  })
  setCssStyles(el, {
    position: 'fixed',
    top: '24px',
    left: '50%',
    transform: 'translateX(-50%)',
    zIndex: '10050',
    maxWidth: 'min(90%, 360px)',
    padding: '10px 16px',
    borderRadius: '6px',
    background: tone === 'error' ? '#ed4014' : 'rgba(0,0,0,0.8)',
    color: '#fff',
    fontSize: '14px',
    lineHeight: '1.4',
    textAlign: 'center',
    pointerEvents: 'none',
    boxSizing: 'border-box',
  })
  document.body.appendChild(el)
  noticeTimer = window.setTimeout(() => {
    el.remove()
    noticeTimer = null
  }, 2000)
}
