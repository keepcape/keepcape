export const READER_ROOT_SELECTOR = '[data-reader-theme]'

export const findReaderRoot = (from?: Element | null) => {
  if (!from) {
    return null
  }
  return from.closest<HTMLElement>(READER_ROOT_SELECTOR)
}
