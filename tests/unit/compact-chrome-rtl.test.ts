import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { computed, nextTick, ref } from 'vue'
import AdaptiveReaderMenu from '@/components/reader-chrome/AdaptiveReaderMenu.vue'
import CompactBottomBar from '@/components/reader-chrome/compact/CompactBottomBar.vue'
import CompactTopBar from '@/components/reader-chrome/compact/CompactTopBar.vue'

const { captionSide } = vi.hoisted(() => {
  const { ref } = require('vue') as typeof import('vue')
  return { captionSide: ref<'left' | 'right'>('left') }
})

vi.mock('@/i18n', () => ({
  useLocale: () => ({
    t: (_key: string, fallback: string) => fallback,
    language: ref('en-US'),
  }),
}))

const appWindowControlsMock = () => ({
  needsCaptionInset: ref(true),
  captionSide,
  captionHostDir: computed(() => (captionSide.value === 'right' ? 'rtl' : 'ltr')),
  onCaptionDoubleClick: () => undefined,
})

vi.mock('@/composables/useAppWindowControls', () => ({
  useAppWindowControls: () => appWindowControlsMock(),
}))

vi.mock('@/composables', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/composables')>()
  return {
    ...actual,
    useAppWindowControls: () => appWindowControlsMock(),
  }
})

const translatorDeps = {
  httpClient: {},
  storage: { kv: {} },
  apiClient: {},
  account: {},
  aiQuota: {},
  locale: {
    getText: (_key: string, fallback: string) => fallback,
    getCurrentLanguage: () => 'en-US',
  },
  events: { emit: () => true },
}

const mountTopBar = (toolsDir: 'ltr' | 'rtl') =>
  mount(CompactTopBar, {
    props: {
      title: 'Chapter',
      isSidebarOpen: false,
      isCaptionColumn: true,
      moreOpen: false,
      toolsDir,
    },
  })

describe('compact chrome follows book direction', () => {
  it('keeps the caption inset on the physical left while tools follow the book', () => {
    captionSide.value = 'left'
    document.documentElement.setAttribute('dir', 'rtl')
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
    expect(header.find('[data-id="reader-compact-back"]').exists()).toBe(false)
    expect(inset.element.nextElementSibling).toBe(tools.element)
    expect(tools.get('[data-id="toggle-sidebar"]').element.nextElementSibling?.className).toContain(
      'flex-1',
    )
    expect(tools.get('[data-id="reader-compact-more"]').element.nextElementSibling).toBeNull()
    expect(tools.find('[title="Close"]').exists()).toBe(false)
    wrapper.unmount()
    document.documentElement.removeAttribute('dir')
  })

  it('puts the caption slot on the physical right when the system title bar is right to left', () => {
    captionSide.value = 'right'
    document.documentElement.setAttribute('dir', 'ltr')
    const wrapper = mountTopBar('ltr')
    const header = wrapper.get('[data-id="reader-compact-header"]')
    const inset = wrapper.get('[data-id="app-window-caption-inset"]')

    expect(header.attributes('dir')).toBe('rtl')
    expect(header.element.firstElementChild).toBe(inset.element)
    wrapper.unmount()
    captionSide.value = 'left'
    document.documentElement.removeAttribute('dir')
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
    expect(source).toContain('data-id="reader-compact-side"')
    expect(source).toContain('<CompactRightRail')
    expect(source).toContain('data-id="reader-compact-back"')
  })

  it('puts the back button in its own capsule above the compact side rail', async () => {
    const previousTouchPoints = navigator.maxTouchPoints
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 1 })
    try {
      const wrapper = mount(AdaptiveReaderMenu, {
        props: {
          translatorDeps,
          isCompact: true,
          visible: true,
          isReady: true,
          title: 'Chapter',
          isBookmarked: false,
          isSidebarOpen: false,
          showToc: false,
          showMarks: false,
          showAi: true,
          showSettings: false,
          showProgress: false,
          showZoom: false,
          showBottomBar: false,
          showSearch: false,
          canSearch: false,
        },
      })
      await nextTick()
      expect(wrapper.find('[data-id="reader-compact-header"] [data-id="reader-compact-back"]').exists()).toBe(
        false,
      )
      const side = wrapper.get('[data-id="reader-compact-side"]')
      const back = side.get('[data-id="reader-compact-back"]')
      const backRail = back.element.closest('[data-id="reader-compact-rail"]')
      expect(back.attributes('title')).toBe('Back')
      expect(back.attributes('aria-label')).toBe('Back')
      expect(backRail).toBeTruthy()
      expect(backRail?.className).toContain('h-[var(--chrome-rail-float)]')
      expect(backRail?.className).toContain('w-[var(--chrome-rail-float)]')
      expect(backRail?.className).toContain('justify-center')
      expect(backRail?.className).toContain('items-center')
      expect(back.get('svg').classes()).toContain('size-4')
      expect(backRail?.querySelector('[data-id="toggle-ai"]')).toBeNull()
      expect(side.find('[data-id="reader-compact-rail"]').exists()).toBe(true)
      expect(side.findAll('[data-id="reader-compact-rail"]')).toHaveLength(1)
      await back.trigger('click')
      expect(wrapper.emitted('close')).toEqual([[]])
      wrapper.unmount()

      const withTools = mount(AdaptiveReaderMenu, {
        props: {
          translatorDeps,
          isCompact: true,
          visible: true,
          isReady: true,
          title: 'Chapter',
          isBookmarked: false,
          isSidebarOpen: false,
          showToc: false,
          showMarks: false,
          showAi: false,
          showSettings: false,
          showProgress: false,
          showZoom: false,
          showBottomBar: false,
          showSearch: false,
          canSearch: false,
        },
      })
      await nextTick()
      const rails = withTools.get('[data-id="reader-compact-side"]').findAll('[data-id="reader-compact-rail"]')
      expect(rails).toHaveLength(2)
      expect(rails[0]?.find('[data-id="reader-compact-back"]').exists()).toBe(true)
      expect(rails[0]?.find('[data-id="toggle-ai"]').exists()).toBe(false)
      expect(rails[1]?.find('[data-id="toggle-ai"]').exists()).toBe(true)
      expect(rails[1]?.find('[data-id="reader-compact-back"]').exists()).toBe(false)
      expect(rails[0]?.classes()).toContain('justify-center')
      expect(rails[1]?.classes().join(' ')).not.toContain('justify-center')
      withTools.unmount()
    } finally {
      Object.defineProperty(navigator, 'maxTouchPoints', {
        configurable: true,
        value: previousTouchPoints,
      })
    }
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

  it('keeps the desktop menu row and its dropdown on the book direction', async () => {
    captionSide.value = 'left'
    document.documentElement.setAttribute('dir', 'ltr')
    const wrapper = mount(AdaptiveReaderMenu, {
      props: {
        translatorDeps,
        isCompact: false,
        visible: true,
        isReady: true,
        title: 'Chapter',
        isBookmarked: false,
        isSidebarOpen: false,
        isCaptionColumn: true,
        showToc: false,
        showMarks: false,
        showAi: true,
        showSettings: false,
        showProgress: false,
        showZoom: false,
        showBottomBar: false,
        showSearch: false,
        canSearch: false,
        textDirection: 'rtl',
      },
    })
    const menu = wrapper.get('[data-id="reader-float-menu"]')
    const row = wrapper.get('[data-id="reader-float-menu-row"]')

    expect(menu.attributes('dir')).toBe('ltr')
    expect(menu.element.firstElementChild).toBe(wrapper.get('[data-id="app-window-caption-inset"]').element)
    expect(row.attributes('dir')).toBe('rtl')

    await wrapper.get('[title="More"]').trigger('click')
    expect(wrapper.get('.absolute.end-0').attributes('dir')).toBe('rtl')
    wrapper.unmount()
    document.documentElement.removeAttribute('dir')
  })
})
