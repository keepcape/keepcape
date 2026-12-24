import type { Reader } from '@foxycape/core/kernal'

export type ReaderOpenPrepare = (reader: Reader) => Promise<void>

export type ReaderOpenSession = {
  setPrepare: (prepare: ReaderOpenPrepare | null) => void
  runPrepare: ReaderOpenPrepare
}

export const createReaderOpenSession = (): ReaderOpenSession => {
  let prepare: ReaderOpenPrepare | null = null
  return {
    setPrepare: (next) => {
      prepare = next
    },
    runPrepare: async (reader) => {
      await prepare?.(reader)
    },
  }
}
