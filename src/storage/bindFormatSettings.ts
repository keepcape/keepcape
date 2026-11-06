import { EventNames, type Reader } from '@foxycape/core/kernal'
import type { IKVStorage } from './IKVStorage'

const PERSIST_DEBOUNCE_MS = 200

export type FormatSettingsPersister = {
  supports: (reader: Reader) => boolean
  persist: (reader: Reader, storage: IKVStorage) => Promise<void>
  shouldPersistLayout: (reader: Reader, payload?: Record<string, unknown>) => boolean
}

const persisters: FormatSettingsPersister[] = []

export const registerFormatSettingsPersister = (persister: FormatSettingsPersister): void => {
  if (!persisters.includes(persister)) {
    persisters.push(persister)
  }
}

const findPersister = (reader: Reader) => persisters.find((item) => item.supports(reader))

export const bindFormatSettings = (reader: Reader, storage: IKVStorage) => {
  let timer: ReturnType<typeof setTimeout> | undefined

  const persist = async () => {
    const persister = findPersister(reader)
    if (!persister) {
      return
    }
    await persister.persist(reader, storage)
  }

  const schedulePersist = () => {
    if (timer) {
      clearTimeout(timer)
    }
    timer = setTimeout(() => {
      void persist()
    }, PERSIST_DEBOUNCE_MS)
  }

  const onOptionsChange = () => {
    schedulePersist()
  }

  const onLayoutChange = (payload?: Record<string, unknown>) => {
    const persister = findPersister(reader)
    if (!persister?.shouldPersistLayout(reader, payload)) {
      return
    }
    schedulePersist()
  }

  const onThemeChange = () => {
    schedulePersist()
  }

  const onDisposed = () => {
    if (timer) {
      clearTimeout(timer)
    }
    reader.events.off(EventNames.OptionsChange, onOptionsChange)
    reader.events.off(EventNames.LayoutChange, onLayoutChange)
    reader.events.off(EventNames.ThemeChange, onThemeChange)
    reader.events.off(EventNames.ReaderDisposed, onDisposed)
  }

  reader.events.on(EventNames.OptionsChange, onOptionsChange)
  reader.events.on(EventNames.LayoutChange, onLayoutChange)
  reader.events.on(EventNames.ThemeChange, onThemeChange)
  reader.events.on(EventNames.ReaderDisposed, onDisposed)
}
