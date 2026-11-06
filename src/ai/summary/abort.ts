const CANCELLED_MESSAGE = 'You have cancelled the task.'

export const abortError = () => new DOMException('The operation was aborted.', 'AbortError')

export const isSummaryAbortError = (error: unknown) => {
  if (!error || typeof error !== 'object') {
    return false
  }
  const name = 'name' in error ? String(error.name) : ''
  if (name === 'AbortError' || name === 'APIUserAbortError') {
    return true
  }
  const message = 'message' in error ? String(error.message) : ''
  return message === CANCELLED_MESSAGE
}

export const throwIfAborted = (signal?: AbortSignal) => {
  if (signal?.aborted) {
    throw abortError()
  }
}

export const SUMMARY_CANCELLED_MESSAGE = CANCELLED_MESSAGE
