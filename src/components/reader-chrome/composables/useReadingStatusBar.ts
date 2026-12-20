import { onBeforeUnmount, watch, type WatchSource } from 'vue'

const wantsHidden = new Map<string, true>()
let nextId = 0
let scheduled = false
let applied = false
let setSystemStatusBarHidden: ((hidden: boolean) => Promise<void>) | undefined

const flush = () => {
  scheduled = false
  const hidden = wantsHidden.size > 0
  if (hidden === applied || !setSystemStatusBarHidden) {
    return
  }
  applied = hidden
  void setSystemStatusBarHidden(hidden)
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
export const useReadingStatusBar = (
  hidden: WatchSource<boolean>,
  hideStatusBar?: (hidden: boolean) => Promise<void>,
) => {
  setSystemStatusBarHidden = hideStatusBar
  const id = `reading-status-bar-${++nextId}`
  watch(
    hidden,
    (value) => {
      report(id, value)
    },
    { immediate: true },
  )
  onBeforeUnmount(() => {
    report(id, false)
  })
}
