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
