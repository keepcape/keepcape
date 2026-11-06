import { onBeforeUnmount, watch, type WatchSource } from 'vue'
import { useMobileHistoryStack, type HistoryTarget } from './useMobileHistoryStack'

export const useHistoryLayer = (isOpen: WatchSource<boolean>, close: () => void) => {
  const holder: HistoryTarget = {}
  const { pushHistoryState, historyBack } = useMobileHistoryStack()

  watch(
    isOpen,
    (open) => {
      if (open) {
        pushHistoryState(holder, close)
        return
      }
      historyBack(holder)
    },
    // Close-then-open in the same tick must historyBack before the next push,
    // otherwise the new layer is popped and closed immediately.
    { flush: 'sync' },
  )

  onBeforeUnmount(() => {
    historyBack(holder)
  })

  const reopen = () => {
    holder.closed = false
    pushHistoryState(holder, close)
  }

  return Object.assign(holder, { reopen })
}
