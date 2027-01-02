const pending = new Set<string>()
const listeners = new Set<(simpleId: string) => void>()

/** Lets sync hold back a new book while this device is still extracting its cover and metadata. */
export const markExtractPending = (simpleId: string) => {
  pending.add(simpleId)
}

export const settleExtract = (simpleId: string) => {
  if (pending.delete(simpleId)) {
    listeners.forEach((listener) => listener(simpleId))
  }
}

export const isExtractPending = (simpleId: string) => pending.has(simpleId)

export const onExtractSettled = (listener: (simpleId: string) => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
