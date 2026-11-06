import { onBeforeUnmount, type Ref } from 'vue'

const PANEL_FADE_MS = 150

export type ToolbarLayoutPoint = { left: number; top: number }

export const useToolbarLayoutMotion = (options: {
  toolbarEl: Ref<HTMLElement | null>
  isVisible: () => boolean
  reposition: (reuseAnchor?: boolean) => ToolbarLayoutPoint | void
}) => {
  let isSwapping = false
  let finishTimer = 0

  const prefersReducedMotion = () =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches

  const clearMotion = (el: HTMLElement) => {
    el.style.opacity = ''
    el.style.transform = ''
    el.style.transformOrigin = ''
    el.style.transition = ''
    el.style.willChange = ''
  }

  const reset = () => {
    isSwapping = false
    if (finishTimer) {
      window.clearTimeout(finishTimer)
      finishTimer = 0
    }
    const el = options.toolbarEl.value
    if (el) {
      clearMotion(el)
    }
  }

  const capture = () => {
    const el = options.toolbarEl.value
    if (!el || !options.isVisible()) {
      return
    }
    isSwapping = true
    if (finishTimer) {
      window.clearTimeout(finishTimer)
      finishTimer = 0
    }
    if (prefersReducedMotion()) {
      return
    }
    el.style.transition = 'none'
    el.style.opacity = '0'
  }

  const play = (reuseAnchor = false) => {
    const el = options.toolbarEl.value
    if (!el) {
      isSwapping = false
      return
    }
    if (!options.isVisible()) {
      reset()
      return
    }

    options.reposition(reuseAnchor)

    const shouldFade = isSwapping && !prefersReducedMotion()
    isSwapping = false
    if (!shouldFade) {
      clearMotion(el)
      return
    }

    void el.offsetWidth
    el.style.willChange = 'opacity'
    el.style.transition = `opacity ${PANEL_FADE_MS}ms ease`
    el.style.opacity = '1'

    finishTimer = window.setTimeout(() => {
      finishTimer = 0
      clearMotion(el)
    }, PANEL_FADE_MS + 30)
  }

  onBeforeUnmount(() => {
    reset()
  })

  return { capture, play, reset }
}
