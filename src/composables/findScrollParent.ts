export const findScrollParent = (el: HTMLElement) => {
  let current = el.parentElement
  while (current) {
    const { overflowY } = getComputedStyle(current)
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return current
    }
    current = current.parentElement
  }
  return document.documentElement
}

export const shouldPlaceMenuAbove = (
  trigger: HTMLElement | null,
  menuHeight: number,
  gap = 4,
) => {
  if (!trigger) {
    return false
  }
  const triggerRect = trigger.getBoundingClientRect()
  const containerRect = findScrollParent(trigger).getBoundingClientRect()
  const bottomBound = Math.min(containerRect.bottom, window.innerHeight)
  return bottomBound - triggerRect.bottom - gap < menuHeight
}
