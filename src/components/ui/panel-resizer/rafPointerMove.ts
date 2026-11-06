export const createRafMove = <T>(apply: (value: T) => void) => {
  let frame = 0
  let pending: T | undefined

  const flushPending = () => {
    if (frame) {
      cancelAnimationFrame(frame)
      frame = 0
    }
    if (pending === undefined) {
      return
    }
    const next = pending
    pending = undefined
    apply(next)
  }

  const schedule = (value: T) => {
    pending = value
    if (frame) {
      return
    }
    frame = requestAnimationFrame(() => {
      frame = 0
      flushPending()
    })
  }

  const cancel = () => {
    if (frame) {
      cancelAnimationFrame(frame)
      frame = 0
    }
    pending = undefined
  }

  return { schedule, flush: flushPending, cancel }
}
