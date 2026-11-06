import { createPinia, setActivePinia } from 'pinia'
import { mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import TabStrip from '@/components/workspace/TabStrip.vue'
import { getTabSidebarWidth, TAB_SIDEBAR_WIDTH } from '@/components/workspace/tabSidebar'
import { useWorkspaceStore } from '@/stores'

vi.mock('@/i18n', () => ({
  useLocale: () => ({
    t: (_key: string, fallback: string) => fallback,
    language: ref('en-US'),
  }),
}))

describe('getTabSidebarWidth', () => {
  it('is zero when the sidebar is closed', () => {
    expect(getTabSidebarWidth(false)).toBe('0px')
  })

  it('uses the rail width plus the leading safe inset when open', () => {
    expect(getTabSidebarWidth(true)).toBe(`calc(${TAB_SIDEBAR_WIDTH} + var(--safe-l))`)
  })
})

describe('TabStrip floating rail', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('overlays the column and does not reserve width when closed', () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const workspace = useWorkspaceStore()
    const column = workspace.columns[0]!
    const wrapper = mount(TabStrip, {
      props: {
        column,
        tabs: workspace.getColumnTabs(column.id),
      },
      global: { plugins: [pinia] },
    })
    const aside = wrapper.get('[data-id="tab-sidebar"]')

    expect(aside.classes()).toContain('absolute')
    expect(aside.classes()).toContain('pointer-events-none')
    expect(aside.classes()).not.toContain('ps-safe-l')
    expect(aside.attributes('style')).toContain('width: 0px')
    expect(wrapper.find('[data-id="tab-sidebar-backdrop"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('shows a transparent backdrop that closes the rail', async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const workspace = useWorkspaceStore()
    const column = workspace.columns[0]!
    workspace.toggleSidebar(column.id)
    const wrapper = mount(TabStrip, {
      props: {
        column,
        tabs: workspace.getColumnTabs(column.id),
      },
      global: { plugins: [pinia] },
    })
    const aside = wrapper.get('[data-id="tab-sidebar"]')
    const backdrop = wrapper.get('[data-id="tab-sidebar-backdrop"]')

    expect(aside.classes()).toContain('absolute')
    expect(aside.classes()).toContain('z-50')
    expect(aside.classes()).toContain('shadow-lg')
    expect(aside.classes()).toContain('ps-safe-l')
    expect(aside.classes()).not.toContain('pointer-events-none')
    expect(aside.attributes('style')).toContain(`width: calc(${TAB_SIDEBAR_WIDTH} + var(--safe-l))`)
    expect(backdrop.classes()).toContain('bg-transparent')

    await backdrop.trigger('click')
    expect(workspace.isSidebarOpen(column.id)).toBe(false)
    wrapper.unmount()
  })

  it('does not close when pointerdown stays on the rail', () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const workspace = useWorkspaceStore()
    const column = workspace.columns[0]!
    workspace.toggleSidebar(column.id)
    const wrapper = mount(TabStrip, {
      props: {
        column,
        tabs: workspace.getColumnTabs(column.id),
      },
      global: { plugins: [pinia] },
    })
    const aside = wrapper.get('[data-id="tab-sidebar"]')
    aside.element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(workspace.isSidebarOpen(column.id)).toBe(true)
    wrapper.unmount()
  })

  it.each(['open-bookshelf', 'add-tab', 'add-column', 'close-section'] as const)(
    'closes the rail after clicking %s',
    async (dataId) => {
      const pinia = createPinia()
      setActivePinia(pinia)
      const workspace = useWorkspaceStore()
      const column = workspace.columns[0]!
      workspace.toggleSidebar(column.id)
      const wrapper = mount(TabStrip, {
        props: {
          column,
          tabs: workspace.getColumnTabs(column.id),
        },
        global: { plugins: [pinia] },
      })

      await wrapper.get(`[data-id="${dataId}"]`).trigger('click')
      expect(workspace.isSidebarOpen(column.id)).toBe(false)
      wrapper.unmount()
    },
  )
})
