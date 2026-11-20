import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import type { CaptionSide, IAppWindow } from '@/window/IAppWindow'

const resolveAppWindow = () => {
  if (!hasHostContext()) {
    return undefined
  }
  return getHostContext().appWindow
}

const isMacOsHost = () => {
  if (!hasHostContext()) {
    return false
  }
  return getHostContext().device.getOS(true) === 'macos'
}

const hasElementFullscreen = () =>
  typeof document !== 'undefined' && document.fullscreenElement != null

export const useAppWindowControls = () => {
  const isMaximized = ref(false)
  const isFullscreen = ref(false)
  const captionSide = ref<CaptionSide>('left')
  const appWindow = resolveAppWindow()
  const hasNativeWindow = computed(() => !!resolveAppWindow())
  const usesSystemCaptionButtons = computed(() => hasNativeWindow.value && isMacOsHost())
  const shouldShowButtons = computed(() => hasNativeWindow.value && !usesSystemCaptionButtons.value)
  const needsCaptionInset = computed(() => usesSystemCaptionButtons.value && !isFullscreen.value)
  const captionHostDir = computed(() =>
    needsCaptionInset.value ? (captionSide.value === 'right' ? 'rtl' : 'ltr') : undefined,
  )

  const syncWindowState = async () => {
    const elementFullscreen = hasElementFullscreen()
    const current = resolveAppWindow()
    if (!current) {
      isMaximized.value = false
      isFullscreen.value = elementFullscreen
      captionSide.value = 'left'
      return
    }
    try {
      const [maximized, fullscreen, side] = await Promise.all([
        current.queryMaximized(),
        current.queryFullscreen(),
        usesSystemCaptionButtons.value ? current.queryCaptionSide() : Promise.resolve('left' as const),
      ])
      isMaximized.value = maximized
      isFullscreen.value = fullscreen || elementFullscreen
      captionSide.value = side === 'right' ? 'right' : 'left'
    } catch {
      isMaximized.value = false
      isFullscreen.value = elementFullscreen
      captionSide.value = 'left'
    }
  }

  const toggleFullscreen = async () => {
    if (hasElementFullscreen()) {
      await document.exitFullscreen()
      await syncWindowState()
      return
    }
    const current = resolveAppWindow()
    if (current) {
      if (await current.queryFullscreen()) {
        await current.exitFullscreen()
      } else {
        await current.enterFullscreen()
      }
      await syncWindowState()
      return
    }
    const root = document.documentElement
    if (typeof root.requestFullscreen !== 'function') {
      return
    }
    await root.requestFullscreen()
    await syncWindowState()
  }

  const run = async (action: (windowApi: IAppWindow) => Promise<void>) => {
    const current = resolveAppWindow()
    if (!current) {
      return
    }
    await action(current)
    await syncWindowState()
  }

  const minimize = () => run((windowApi) => windowApi.minimize())
  const maximize = () => run((windowApi) => windowApi.maximize())
  const restore = () => run((windowApi) => windowApi.restore())
  const toggleMaximized = () => run((windowApi) => windowApi.toggleMaximized())
  const close = () => run((windowApi) => windowApi.close())

  const onCaptionDoubleClick = (event: MouseEvent) => {
    if (!shouldShowButtons.value) {
      return
    }
    if ((event.target as HTMLElement | null)?.closest('button, a, input, textarea, [role="button"]')) {
      return
    }
    void toggleMaximized()
  }

  let unsubscribeBounds: (() => void) | undefined

  const onFullscreenChange = () => {
    void syncWindowState()
  }

  onMounted(() => {
    void syncWindowState()
    document.addEventListener('fullscreenchange', onFullscreenChange)
    unsubscribeBounds = appWindow?.subscribeBoundsChange(() => {
      void syncWindowState()
    })
  })

  onBeforeUnmount(() => {
    document.removeEventListener('fullscreenchange', onFullscreenChange)
    unsubscribeBounds?.()
  })

  return {
    hasNativeWindow,
    usesSystemCaptionButtons,
    shouldShowButtons,
    needsCaptionInset,
    captionSide,
    captionHostDir,
    isMaximized,
    isFullscreen,
    toggleFullscreen,
    minimize,
    maximize,
    restore,
    toggleMaximized,
    close,
    onCaptionDoubleClick,
  }
}
