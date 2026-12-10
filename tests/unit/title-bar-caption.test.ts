import { flushPromises, mount } from '@vue/test-utils'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'
import TitleBar from '@/components/reader-chrome/TitleBar.vue'
import { setHostContext } from '@/hostContext'
import type { IHostContext } from '@/IHostContext'
import type { IAppWindow } from '@/window/IAppWindow'

vi.mock('@/i18n', () => ({
  useLocale: () => ({
    t: (_key: string, fallback: string) => fallback,
    language: ref('ar'),
  }),
}))

const createAppWindow = (captionSide: 'left' | 'right'): IAppWindow => ({
  minimize: async () => undefined,
  maximize: async () => undefined,
  restore: async () => undefined,
  toggleMaximized: async () => undefined,
  close: async () => undefined,
  queryMaximized: async () => false,
  queryFullscreen: async () => false,
  queryCaptionSide: async () => captionSide,
  enterFullscreen: async () => undefined,
  exitFullscreen: async () => undefined,
  subscribeBoundsChange: () => () => undefined,
})

const mountTitleBar = () =>
  mount(TitleBar, {
    props: {
      title: 'Chapter',
      reserveCaption: true,
    },
  })

describe('TitleBar caption inset', () => {
  beforeEach(() => {
    document.documentElement.setAttribute('dir', 'rtl')
    setHostContext({
      appWindow: createAppWindow('left'),
      device: { getOS: () => 'macos' },
    } as unknown as IHostContext)
  })

  it('keeps the gap on the physical left when the app is right to left', async () => {
    const wrapper = mountTitleBar()
    await flushPromises()
    const bar = wrapper.get('[data-id="reader-title-bar"]')

    expect(bar.attributes('dir')).toBe('rtl')
    expect(bar.classes()).toContain('pl-[max(2.5rem,var(--safe-l),var(--safe-r))]')
    expect(bar.classes()).toContain('pr-[max(1rem,var(--safe-l),var(--safe-r))]')
    expect(bar.classes().join(' ')).not.toContain('ps-[')
    wrapper.unmount()
    document.documentElement.removeAttribute('dir')
  })

  it('moves the gap to the physical right when the system title bar is right to left', async () => {
    setHostContext({
      appWindow: createAppWindow('right'),
      device: { getOS: () => 'macos' },
    } as unknown as IHostContext)
    const wrapper = mountTitleBar()
    await flushPromises()
    const bar = wrapper.get('[data-id="reader-title-bar"]')

    expect(bar.attributes('dir')).toBe('rtl')
    expect(bar.classes()).toContain('pr-[max(2.5rem,var(--safe-l),var(--safe-r))]')
    expect(bar.classes()).toContain('pl-[max(1rem,var(--safe-l),var(--safe-r))]')
    wrapper.unmount()
    document.documentElement.removeAttribute('dir')
  })
})
