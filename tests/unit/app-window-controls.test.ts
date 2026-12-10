import { flushPromises, mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppWindowControls } from '@/composables/useAppWindowControls'
import { setHostContext } from '@/hostContext'
import type { IHostContext } from '@/IHostContext'
import type { IAppWindow } from '@/window/IAppWindow'
import { appWindowChannels } from '@/window/appWindowChannels'

const createAppWindow = (): IAppWindow & {
  maximized: boolean
  fullscreen: boolean
  captionSide: 'left' | 'right'
} => {
  const listeners = new Set<() => void>()
  const api = {
    maximized: false,
    fullscreen: false,
    captionSide: 'left' as 'left' | 'right',
    minimize: vi.fn(async () => undefined),
    maximize: vi.fn(async () => {
      api.maximized = true
    }),
    restore: vi.fn(async () => {
      api.maximized = false
    }),
    toggleMaximized: vi.fn(async () => {
      api.maximized = !api.maximized
    }),
    close: vi.fn(async () => undefined),
    queryMaximized: vi.fn(async () => api.maximized),
    queryFullscreen: vi.fn(async () => api.fullscreen),
    queryCaptionSide: vi.fn(async () => api.captionSide),
    enterFullscreen: vi.fn(async () => {
      api.fullscreen = true
    }),
    exitFullscreen: vi.fn(async () => {
      api.fullscreen = false
    }),
    subscribeBoundsChange: vi.fn((listener: () => void) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    }),
  }
  return api
}

const HostProbe = defineComponent({
  setup() {
    return useAppWindowControls()
  },
  template: '<div />',
})

describe('useAppWindowControls', () => {
  beforeEach(() => {
    setHostContext(undefined as unknown as IHostContext)
  })

  it('hides caption buttons when the host has no native window', () => {
    const wrapper = mount(HostProbe)
    expect(wrapper.vm.shouldShowButtons).toBe(false)
    expect(wrapper.vm.needsCaptionInset).toBe(false)
    wrapper.unmount()
  })

  it('shows Windows caption buttons and toggles maximized state', async () => {
    const appWindow = createAppWindow()
    setHostContext({
      appWindow,
      device: { getOS: () => 'windows' },
    } as unknown as IHostContext)

    const wrapper = mount(HostProbe)
    await flushPromises()
    expect(wrapper.vm.shouldShowButtons).toBe(true)
    expect(wrapper.vm.isMaximized).toBe(false)

    await wrapper.vm.toggleMaximized()
    expect(appWindow.toggleMaximized).toHaveBeenCalledTimes(1)
    expect(wrapper.vm.isMaximized).toBe(true)
    wrapper.unmount()
  })

  it('hides the traffic-light inset while fullscreen on macOS', async () => {
    const appWindow = createAppWindow()
    appWindow.fullscreen = true
    setHostContext({
      appWindow,
      device: { getOS: () => 'macos' },
    } as unknown as IHostContext)

    const wrapper = mount(HostProbe)
    await flushPromises()
    expect(wrapper.vm.shouldShowButtons).toBe(false)
    expect(wrapper.vm.needsCaptionInset).toBe(false)
    wrapper.unmount()
  })

  it('fullscreens the document when the host has no native window', async () => {
    const requestFullscreen = vi.fn(async () => undefined)
    document.documentElement.requestFullscreen = requestFullscreen

    const wrapper = mount(HostProbe)
    await wrapper.vm.toggleFullscreen()
    expect(requestFullscreen).toHaveBeenCalledTimes(1)
    wrapper.unmount()
  })

  it('exits an existing element fullscreen before changing the native window', async () => {
    const exitFullscreen = vi.fn(async () => undefined)
    document.exitFullscreen = exitFullscreen
    const fullscreenElement = document.createElement('div')
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      get: () => fullscreenElement,
    })
    const appWindow = createAppWindow()
    setHostContext({
      appWindow,
      device: { getOS: () => 'windows' },
    } as unknown as IHostContext)

    const wrapper = mount(HostProbe)
    try {
      await flushPromises()
      await wrapper.vm.toggleFullscreen()
      expect(exitFullscreen).toHaveBeenCalledTimes(1)
      expect(appWindow.enterFullscreen).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        get: () => null,
      })
    }
  })

  it('toggles native window fullscreen', async () => {
    const appWindow = createAppWindow()
    setHostContext({
      appWindow,
      device: { getOS: () => 'windows' },
    } as unknown as IHostContext)

    const wrapper = mount(HostProbe)
    await flushPromises()
    await wrapper.vm.toggleFullscreen()
    expect(appWindow.enterFullscreen).toHaveBeenCalledTimes(1)
    expect(wrapper.vm.isFullscreen).toBe(true)

    await wrapper.vm.toggleFullscreen()
    expect(appWindow.exitFullscreen).toHaveBeenCalledTimes(1)
    expect(wrapper.vm.isFullscreen).toBe(false)
    wrapper.unmount()
  })

  it('uses system traffic lights on macOS', async () => {
    setHostContext({
      appWindow: createAppWindow(),
      device: { getOS: () => 'macos' },
    } as unknown as IHostContext)

    const wrapper = mount(HostProbe)
    await flushPromises()
    expect(wrapper.vm.shouldShowButtons).toBe(false)
    expect(wrapper.vm.needsCaptionInset).toBe(true)
    expect(wrapper.vm.captionSide).toBe('left')
    expect(wrapper.vm.captionHostDir).toBe('ltr')
    wrapper.unmount()
  })

  it('follows a right-to-left system title bar on macOS', async () => {
    const appWindow = createAppWindow()
    appWindow.captionSide = 'right'
    setHostContext({
      appWindow,
      device: { getOS: () => 'macos' },
    } as unknown as IHostContext)

    const wrapper = mount(HostProbe)
    await flushPromises()
    expect(wrapper.vm.captionSide).toBe('right')
    expect(wrapper.vm.captionHostDir).toBe('rtl')
    expect(wrapper.vm.needsCaptionInset).toBe(true)
    wrapper.unmount()
  })

  it('drops the caption row direction while fullscreen', async () => {
    const appWindow = createAppWindow()
    appWindow.captionSide = 'right'
    appWindow.fullscreen = true
    setHostContext({
      appWindow,
      device: { getOS: () => 'macos' },
    } as unknown as IHostContext)

    const wrapper = mount(HostProbe)
    await flushPromises()
    expect(wrapper.vm.needsCaptionInset).toBe(false)
    expect(wrapper.vm.captionHostDir).toBeUndefined()
    wrapper.unmount()
  })
})

describe('appWindowChannels', () => {
  it('uses dedicated appWindow IPC names', () => {
    expect(appWindowChannels.minimize).toBe('appWindow:minimize')
    expect(appWindowChannels.toggleMaximized).toBe('appWindow:toggleMaximized')
    expect(appWindowChannels.queryMaximized).toBe('appWindow:queryMaximized')
    expect(appWindowChannels.boundsChanged).toBe('appWindow:boundsChanged')
  })
})
