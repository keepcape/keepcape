import { mount } from '@vue/test-utils'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import MarkToolbarActions from '@/components/reader-chrome/mark/MarkToolbarActions.vue'
import { MARK_TOOLBAR_SCROLL_ATTR } from '@/components/reader-chrome/mark/types'
import { READER_DEFAULTS } from '@/settings'
import { useSettingsStore } from '@/stores'

vi.mock('@/i18n', () => ({
  useLocale: () => ({
    t: (_key: string, fallback: string) => fallback,
    language: ref('en-US'),
  }),
}))

const labels = {
  copyDesc: () => 'Copy',
  markPen: () => 'Highlight',
  wavy: () => 'Wavy',
  underline: () => 'Underline',
  delete: () => 'Delete',
  note: () => 'Note',
  translate: () => 'Translate',
  askAi: () => 'Ask AI',
  ttsFromHere: () => 'Read aloud',
  explainPassage: () => 'Explain',
  lookupWord: () => 'Look up',
}

const mountActions = (markId = '') =>
  mount(MarkToolbarActions, {
    props: {
      activeStyle: '',
      markId,
      labels,
      showNoteButton: true,
      mountEl: document.body,
      active: true,
    },
  })

describe('MarkToolbarActions overflow scroll', () => {
  afterEach(() => {
    const settings = useSettingsStore()
    settings.reader = { ...READER_DEFAULTS }
  })

  it('keeps the action row in a horizontally scrollable capsule', () => {
    const wrapper = mountActions()
    const scroller = wrapper.get(`[${MARK_TOOLBAR_SCROLL_ATTR}]`)
    const classes = scroller.classes().join(' ')

    expect(classes).toContain('min-w-0')
    expect(classes).toContain('overflow-x-auto')
    expect(classes).toContain('overscroll-x-contain')
    expect(classes).toContain('touch-pan-x')
    expect(classes).toContain('justify-safe-center')
    expect(classes).toContain('[scrollbar-width:none]')

    const shell = scroller.element.parentElement
    expect(shell).toBeInstanceOf(HTMLElement)
    const shellClasses = (shell as HTMLElement).className
    expect(shellClasses).toContain('max-w-full')
    expect(shellClasses).toContain('px-4')
    expect(shellClasses).not.toContain('overflow-x-auto')
    wrapper.unmount()
  })

  it('does not shrink action buttons when every icon is visible', async () => {
    const wrapper = mountActions('mark-1')
    const settings = useSettingsStore()
    settings.reader = {
      ...READER_DEFAULTS,
      displayNoteInToolbar: true,
      displayTtsInToolbar: true,
      displayAiInToolbar: true,
    }
    await nextTick()

    const scroller = wrapper.get(`[${MARK_TOOLBAR_SCROLL_ATTR}]`)
    const buttons = scroller.findAll('button')

    expect(buttons.length).toBeGreaterThanOrEqual(10)
    for (const button of buttons) {
      expect(button.classes()).toContain('shrink-0')
    }
    wrapper.unmount()
  })
})
