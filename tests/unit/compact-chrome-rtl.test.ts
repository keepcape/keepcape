import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import CompactBottomBar from '@/components/reader-chrome/compact/CompactBottomBar.vue'
import CompactTopBar from '@/components/reader-chrome/compact/CompactTopBar.vue'

vi.mock('@/i18n', () => ({
  useLocale: () => ({
    t: (_key: string, fallback: string) => fallback,
    language: ref('en-US'),
  }),
}))

vi.mock('@/composables/useAppWindowControls', () => ({
  useAppWindowControls: () => ({
    needsCaptionInset: ref(true),
    onCaptionDoubleClick: () => undefined,
  }),
}))

const mountTopBar = (toolsDir: 'ltr' | 'rtl') =>
  mount(CompactTopBar, {
    props: {
      title: 'Chapter',
      isSidebarOpen: false,
      isLeadingColumn: true,
      moreOpen: false,
      toolsDir,
    },
  })

describe('compact chrome follows book direction', () => {
  it('keeps the caption inset on the physical left while tools follow the book', () => {
    const wrapper = mountTopBar('rtl')
    const header = wrapper.get('[data-id="reader-compact-header"]')
    const tools = header.get('div[dir="rtl"]')
    const inset = wrapper.get('[data-id="app-window-caption-inset"]')

    expect(header.attributes('dir')).toBe('ltr')
    expect(header.classes().join(' ')).toContain('pl-[max(0.25rem,var(--safe-l))]')
    expect(header.classes().join(' ')).toContain('pr-[max(0.25rem,var(--safe-r))]')
    expect(header.classes().join(' ')).not.toContain('ps-[')
    expect(header.classes().join(' ')).not.toContain('pe-[')
    expect(header.element.firstElementChild).toBe(inset.element)
    const back = header.get('[data-id="reader-compact-back"]')
    expect(inset.element.nextElementSibling).toBe(back.element)
    expect(back.element.nextElementSibling).toBe(tools.element)
    expect(back.attributes('title')).toBe('Back')
    expect(tools.get('[data-id="toggle-sidebar"]').element.nextElementSibling?.className).toContain(
      'flex-1',
    )
    expect(tools.get('[data-id="reader-compact-more"]').element.nextElementSibling).toBeNull()
    expect(tools.find('[title="Close"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('mirrors compact top tools when the book is LTR', () => {
    const wrapper = mountTopBar('ltr')
    const header = wrapper.get('[data-id="reader-compact-header"]')
    expect(header.get('div[dir="ltr"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it('hides the tab sidebar toggle on a narrow touch screen', async () => {
    const previousWidth = window.innerWidth
    const previousTouchPoints = navigator.maxTouchPoints
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 1 })
    try {
      const wrapper = mountTopBar('ltr')
      await nextTick()
      expect(wrapper.find('[data-id="toggle-sidebar"]').exists()).toBe(false)
      wrapper.unmount()
    } finally {
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: previousWidth })
      Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: previousTouchPoints })
    }
  })

  it('pins the compact rail to the book inline-end and the matching physical safe inset', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../../src/components/reader-chrome/AdaptiveReaderMenu.vue'),
      'utf8',
    )
    expect(source).toContain('end-[max(0.75rem,var(--safe-r))]')
    expect(source).toContain('rtl:end-[max(0.75rem,var(--safe-l))]')
    expect(source).toContain('<CompactRightRail')
  })

  it('uses physical left/right safe padding on the compact bottom bar', () => {
    const wrapper = mount(CompactBottomBar, {
      props: {
        showToc: false,
        showMarks: false,
        showProgress: false,
        showSettings: false,
      },
    })
    const bar = wrapper.get('[data-id="reader-compact-menu"]')
    const classes = bar.classes().join(' ')
    expect(classes).toContain('pl-[max(0.25rem,var(--safe-l))]')
    expect(classes).toContain('pr-[max(0.25rem,var(--safe-r))]')
    expect(classes).not.toContain('ps-[')
    expect(classes).not.toContain('pe-[')
    expect(bar.get('[data-id="toggle-toc"]').exists()).toBe(true)
    expect(bar.get('[data-id="toggle-settings"]').exists()).toBe(true)
    wrapper.unmount()
  })
})
