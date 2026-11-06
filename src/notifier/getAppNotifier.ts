import type { INotifier } from '@foxycape/core/kernal'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { DomNotifier } from '@/notifier/DomNotifier'

let fallbackNotifier: DomNotifier | undefined

export const getAppNotifier = (): INotifier => {
  const fromReader =
    ReaderHub.getFocusReader()?.notifier ??
    ReaderHub.getActiveReader()?.notifier ??
    ReaderHub.readers[0]?.notifier
  if (fromReader) {
    return fromReader
  }
  if (!fallbackNotifier) {
    fallbackNotifier = new DomNotifier()
  }
  return fallbackNotifier
}
