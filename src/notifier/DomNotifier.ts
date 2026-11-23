import type { INotifier } from '@foxycape/core/kernal'

type NoticeTone = 'info' | 'success' | 'error'

export type NoticeAction = {
  label: string
  onClick: () => void
}

export type NoticePlacement = 'top' | 'bottom'

export type NoticeOptions = {
  duration?: number
  action?: NoticeAction
  placement?: NoticePlacement
  /** Second line, shown above the action when a saved file should name its path. */
  detail?: string
}

const NOTICE_BACKGROUNDS: Record<NoticeTone, string> = {
  info: 'rgba(0,0,0,0.8)',
  success: 'rgba(0,0,0,0.8)',
  error: '#ed4014',
}

export class DomNotifier implements INotifier {
  private host?: Document | HTMLElement
  private timer: number | null = null
  private readonly noticeId = `keepcape-notice-${Math.random().toString(36).slice(2)}`

  async initialize(rootElement: Document | HTMLElement): Promise<void> {
    this.host = rootElement
  }

  info(message: string, options?: NoticeOptions): void {
    this.show(message, 'info', options)
  }

  success(message: string, options?: NoticeOptions): void {
    this.show(message, 'success', options)
  }

  error(message: string, options?: NoticeOptions): void {
    this.show(message, 'error', options)
  }

  closeAll(): void {
    this.clearTimer()
    this.getNoticeElement()?.remove()
  }

  async dispose(): Promise<void> {
    this.closeAll()
    this.host = undefined
  }

  private show = (message: string, tone: NoticeTone, options?: NoticeOptions) => {
    if (typeof document === 'undefined' || !message) {
      return
    }
    this.closeAll()
    const el = document.createElement('div')
    el.className = 'keepcape-notice'
    el.id = this.noticeId
    el.setAttribute('role', 'status')
    el.setAttribute('aria-live', 'polite')
    const action = options?.action
    const detail = options?.detail?.trim() ?? ''
    const placement = options?.placement === 'bottom' ? 'bottom' : 'top'
    const interactive = Boolean(action) || detail.length > 0
    Object.assign(el.style, {
      position: 'fixed',
      top: placement === 'bottom' ? 'auto' : 'calc(var(--safe-t) + var(--safe-gutter))',
      bottom: placement === 'bottom' ? 'calc(var(--safe-b) + var(--safe-gutter))' : 'auto',
      left: '50%',
      transform: 'translateX(-50%)',
      zIndex: '10050',
      width: detail ? 'min(calc(100vw - var(--safe-l) - var(--safe-r) - 2 * var(--safe-gutter)), 420px)' : 'max-content',
      maxWidth: `min(calc(100vw - var(--safe-l) - var(--safe-r) - 2 * var(--safe-gutter)), ${detail ? 420 : 360}px)`,
      padding: interactive ? '10px 12px 10px 16px' : '10px 16px',
      borderRadius: '6px',
      background: NOTICE_BACKGROUNDS[tone],
      color: '#fff',
      fontSize: '14px',
      lineHeight: '1.4',
      textAlign: interactive ? 'start' : 'center',
      pointerEvents: interactive ? 'auto' : 'none',
      boxSizing: 'border-box',
    })
    if (detail) {
      el.style.display = 'flex'
      el.style.flexDirection = 'column'
      el.style.alignItems = 'stretch'
      el.style.gap = '6px'
      const title = document.createElement('div')
      title.textContent = message
      const path = document.createElement('div')
      path.textContent = detail
      Object.assign(path.style, {
        fontSize: '12px',
        lineHeight: '1.4',
        opacity: '0.92',
        wordBreak: 'break-all',
      })
      el.append(title, path)
      if (action) {
        el.append(this.createActionButton(action))
      }
    } else if (action) {
      el.style.display = 'flex'
      el.style.alignItems = 'center'
      el.style.gap = '10px'
      const text = document.createElement('span')
      text.textContent = message
      text.style.flex = '1'
      el.append(text, this.createActionButton(action))
    } else {
      el.textContent = message
    }
    this.getMountTarget().appendChild(el)
    this.timer = window.setTimeout(() => {
      el.remove()
      this.timer = null
    }, options?.duration ?? (action ? 6000 : 2000))
  }

  private createActionButton = (action: NoticeAction) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = action.label
    button.setAttribute('data-id', 'keepcape-notice-action')
    Object.assign(button.style, {
      alignSelf: 'flex-start',
      flexShrink: '0',
      margin: '0',
      border: '1px solid rgba(255,255,255,0.45)',
      background: 'transparent',
      color: '#fff',
      borderRadius: '999px',
      padding: '2px 8px',
      fontSize: '12px',
      lineHeight: '1.3',
      cursor: 'pointer',
    })
    button.addEventListener('click', (event) => {
      event.stopPropagation()
      this.closeAll()
      action.onClick()
    })
    return button
  }

  private getMountTarget = (): HTMLElement => {
    const owner = this.getOwnerDocument()
    return owner.getElementById('overlay-root') ?? owner.body ?? owner.documentElement
  }

  private getOwnerDocument = (): Document => {
    if (!this.host) {
      return document
    }
    if (this.host instanceof Document) {
      return this.host
    }
    return this.host.ownerDocument ?? document
  }

  private getNoticeElement = (): HTMLElement | null =>
    this.getOwnerDocument().getElementById(this.noticeId)

  private clearTimer = () => {
    if (this.timer == null) {
      return
    }
    window.clearTimeout(this.timer)
    this.timer = null
  }
}
