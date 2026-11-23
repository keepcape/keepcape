import { afterEach, describe, expect, it, vi } from 'vitest'
import { DomNotifier } from '@/notifier/DomNotifier'

describe('DomNotifier', () => {
  afterEach(() => {
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('renders an action button that can open settings', async () => {
    const notifier = new DomNotifier()
    await notifier.initialize(document)
    const onClick = vi.fn()
    notifier.info('Use AI for better quality.', {
      duration: 6000,
      action: { label: 'Settings', onClick },
    })
    const notice = document.querySelector('.keepcape-notice')
    const button = document.querySelector<HTMLButtonElement>('[data-id="keepcape-notice-action"]')
    expect(notice?.textContent).toContain('Use AI for better quality.')
    expect(button?.textContent).toBe('Settings')
    button?.click()
    expect(onClick).toHaveBeenCalledTimes(1)
    expect(document.querySelector('.keepcape-notice')).toBeNull()
    await notifier.dispose()
  })

  it('pins an action notice to the bottom when asked', async () => {
    const notifier = new DomNotifier()
    await notifier.initialize(document)
    notifier.success('Exported', {
      placement: 'bottom',
      action: { label: 'View', onClick: () => undefined },
    })
    const notice = document.querySelector<HTMLElement>('.keepcape-notice')
    expect(notice?.style.bottom).toBe('calc(var(--safe-b) + var(--safe-gutter))')
    expect(notice?.style.top).toBe('auto')
    expect(document.querySelector('[data-id="keepcape-notice-action"]')?.textContent).toBe('View')
    await notifier.dispose()
  })

  it('stacks a saved file as title, path, and view', async () => {
    const notifier = new DomNotifier()
    await notifier.initialize(document)
    const onClick = vi.fn()
    notifier.success('已保存', {
      detail: '/home/keepcape/exports/notes.md',
      placement: 'bottom',
      action: { label: '查看', onClick },
    })
    const notice = document.querySelector<HTMLElement>('.keepcape-notice')
    expect(notice?.style.flexDirection).toBe('column')
    expect(notice?.textContent).toContain('已保存')
    expect(notice?.textContent).toContain('/home/keepcape/exports/notes.md')
    expect(document.querySelector('[data-id="keepcape-notice-action"]')?.textContent).toBe('查看')
    await notifier.dispose()
  })

  it('sizes a short notice by content instead of leftover viewport width', async () => {
    const notifier = new DomNotifier()
    await notifier.initialize(document)
    notifier.info('Press back again to exit.')
    const notice = document.querySelector<HTMLElement>('.keepcape-notice')
    expect(notice?.style.width).toBe('max-content')
    expect(notice?.style.maxWidth).toBe(
      'min(calc(100vw - var(--safe-l) - var(--safe-r) - 2 * var(--safe-gutter)), 360px)',
    )
    await notifier.dispose()
  })
})
