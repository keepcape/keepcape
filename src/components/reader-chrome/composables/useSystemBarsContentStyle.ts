import { onBeforeUnmount, watch, type WatchSource } from 'vue'
import { getHostContext, hasHostContext } from '@/hostContext'

export type SystemBarsContentReport = {
  active: boolean
  contentDark: boolean
  appChromeCoversBars: boolean
}

const reports = new Map<string, SystemBarsContentReport>()
let nextId = 0
let scheduled = false
let applied: 'dark' | 'light' | null | undefined

const resolvedStyle = (): 'dark' | 'light' | null => {
  const active = [...reports.values()].find((report) => report.active)
  if (!active || active.appChromeCoversBars) {
    return null
  }
  return active.contentDark ? 'dark' : 'light'
}

const flush = () => {
  scheduled = false
  if (!hasHostContext()) {
    return
  }
  const next = resolvedStyle()
  if (next === applied) {
    return
  }
  applied = next
  void getHostContext().setSystemBarsContentStyle?.(next)
}

const schedule = () => {
  if (scheduled) {
    return
  }
  scheduled = true
  queueMicrotask(flush)
}

/** Icon color follows the active reading surface, or the app theme when nothing covers the bars. */
export const useSystemBarsContentStyle = (report: WatchSource<SystemBarsContentReport>) => {
  const id = `system-bars-content-${++nextId}`
  watch(
    report,
    (value) => {
      reports.set(id, value)
      schedule()
    },
    { immediate: true },
  )
  onBeforeUnmount(() => {
    reports.delete(id)
    schedule()
  })
}
