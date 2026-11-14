import { onBeforeUnmount, watch, type WatchSource } from 'vue'
import { syncContentSafeArea } from '@/composables/safeArea'
import { getHostContext, hasHostContext } from '@/hostContext'

const wantsHidden = new Map<string, true>()
let nextId = 0
let scheduled = false
let applied = false
let geometryListeners = 0

const onGeometryChange = () => {
  syncContentSafeArea(applied)
}

const bindGeometry = () => {
  if (typeof window === 'undefined') {
    return
  }
  if (geometryListeners === 0) {
    window.addEventListener('resize', onGeometryChange)
    window.visualViewport?.addEventListener('resize', onGeometryChange)
  }
  geometryListeners += 1
}

const unbindGeometry = () => {
  if (typeof window === 'undefined') {
    return
  }
  geometryListeners = Math.max(0, geometryListeners - 1)
  if (geometryListeners === 0) {
    window.removeEventListener('resize', onGeometryChange)
    window.visualViewport?.removeEventListener('resize', onGeometryChange)
  }
}

const flush = () => {
  scheduled = false
  const hidden = wantsHidden.size > 0
  if (hidden === applied || !hasHostContext()) {
    return
  }
  applied = hidden
  syncContentSafeArea(hidden)
  void getHostContext().setSystemStatusBarHidden?.(hidden).then(() => {
    if ((wantsHidden.size > 0) !== hidden) {
      return
    }
    syncContentSafeArea(hidden, true)
  })
}

const schedule = () => {
  if (scheduled) {
    return
  }
  scheduled = true
  queueMicrotask(flush)
}

const report = (id: string, hidden: boolean) => {
  if (hidden) {
    wantsHidden.set(id, true)
  } else {
    wantsHidden.delete(id)
  }
  schedule()
}

/** Hide the OS status bar while this surface is the visible reading view. Reports in the same turn are merged. */
export const useReadingStatusBar = (hidden: WatchSource<boolean>) => {
  const id = `reading-status-bar-${++nextId}`
  bindGeometry()
  watch(
    hidden,
    (value) => {
      report(id, value)
    },
    { immediate: true },
  )
  onBeforeUnmount(() => {
    report(id, false)
    unbindGeometry()
  })
}
