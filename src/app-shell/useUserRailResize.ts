import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { createRafMove } from '@/components/ui/panel-resizer/rafPointerMove'
import { useHomeShellStore } from '@/stores'
import {
  clampUserRailWidth,
  USER_RAIL_OVERLAY_MIN_WIDTH,
  USER_RAIL_PINNED_MIN_WIDTH,
} from './userRail'

type UserRailResizeSession = {
  startX: number
  startWidth: number
  isRtl: boolean
}

export const useUserRailResize = () => {
  const homeShell = useHomeShellStore()
  const shellRef = ref<HTMLElement | null>(null)
  const shellWidth = ref(0)
  let resizeObserver: ResizeObserver | undefined
  let userRailResize: UserRailResizeSession | null = null

  const measureShell = () => {
    const width = shellRef.value?.clientWidth ?? 0
    if (width > 0) {
      shellWidth.value = width
    }
  }

  const railMinWidth = computed(() =>
    homeShell.isWide ? USER_RAIL_PINNED_MIN_WIDTH : USER_RAIL_OVERLAY_MIN_WIDTH,
  )
  const railWidth = computed(() =>
    clampUserRailWidth(homeShell.railWidth, shellWidth.value, railMinWidth.value),
  )

  const isRtlShell = () =>
    !!shellRef.value && getComputedStyle(shellRef.value).direction === 'rtl'

  const applyUserRailResize = (clientX: number) => {
    if (!userRailResize) {
      return
    }
    const delta = clientX - userRailResize.startX
    const next = userRailResize.startWidth + (userRailResize.isRtl ? -delta : delta)
    homeShell.setRailWidth(clampUserRailWidth(next, shellWidth.value), false)
  }

  const railMove = createRafMove(applyUserRailResize)

  const onUserRailPointerMove = (event: PointerEvent) => {
    railMove.schedule(event.clientX)
  }

  const endUserRailResize = () => {
    if (!userRailResize) {
      return
    }
    railMove.flush()
    userRailResize = null
    window.removeEventListener('pointermove', onUserRailPointerMove)
    window.removeEventListener('pointerup', endUserRailResize)
    window.removeEventListener('pointercancel', endUserRailResize)
    homeShell.setRailWidth(homeShell.railWidth, true)
  }

  const beginUserRailResize = (event: PointerEvent) => {
    event.preventDefault()
    userRailResize = {
      startX: event.clientX,
      startWidth: railWidth.value,
      isRtl: isRtlShell(),
    }
    window.addEventListener('pointermove', onUserRailPointerMove)
    window.addEventListener('pointerup', endUserRailResize)
    window.addEventListener('pointercancel', endUserRailResize)
  }

  onMounted(() => {
    measureShell()
    if (typeof ResizeObserver === 'undefined' || !shellRef.value) {
      return
    }
    resizeObserver = new ResizeObserver(measureShell)
    resizeObserver.observe(shellRef.value)
  })

  onBeforeUnmount(() => {
    resizeObserver?.disconnect()
    railMove.cancel()
    endUserRailResize()
  })

  return {
    shellRef,
    railWidth,
    beginUserRailResize,
  }
}
