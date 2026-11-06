import type { Reader } from '@foxycape/core/kernal'
import { ReaderHub } from '@foxycape/core/ReaderHub'

const readers = new Map<string, Reader>()

export const bindTabReader = (tabId: string, reader: Reader) => {
  readers.set(tabId, reader)
}

/** Drop this tab's reader. When `expected` is set, only that instance is removed. */
export const takeTabReader = (tabId: string, expected?: Reader) => {
  const reader = readers.get(tabId)
  if (!reader || (expected && reader !== expected)) {
    return undefined
  }
  readers.delete(tabId)
  return reader
}

/** Dispose the reader bound to this tab. Returns undefined when there is nothing to wait for. */
export const disposeTabReader = (tabId: string): Promise<void> | undefined => {
  const reader = takeTabReader(tabId)
  if (!reader || reader.disposed || !ReaderHub.getReader(reader.id)) {
    return undefined
  }
  return ReaderHub.disposeReader(reader).then(() => undefined)
}
