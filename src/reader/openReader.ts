import type { OpenOptions, Reader } from '@foxycape/core/kernal'
import {
  registerFormatCapabilities,
  type RegisterFormatCapabilitiesPorts,
} from '@/mediaTypes/registerFormatCapabilities'
import type { IKVStorage } from '@/storage/IKVStorage'
import { applyStoredReaderTheme, type ReaderThemePorts } from '@/theme'
import type { ReaderOpenPrepare } from './readerOpenSession'

export type { ReaderOpenPrepare } from './readerOpenSession'

export type OpenReaderPorts = {
  format: RegisterFormatCapabilitiesPorts
  theme: {
    kv: IKVStorage
    ports: ReaderThemePorts
  }
  prepare?: ReaderOpenPrepare
}

const preparedReaders = new WeakSet<Reader>()

const installOpenRenderer = (
  reader: Reader,
  ports: Pick<OpenReaderPorts, 'prepare'>,
) => {
  if (preparedReaders.has(reader)) {
    return
  }
  preparedReaders.add(reader)
  const previousOnRenderer = reader.onRenderer
  reader.onRenderer = async (renderer) => {
    await previousOnRenderer?.(renderer)
    if (ports.prepare) {
      await ports.prepare(reader)
    }
  }
}

export const openReader = async (
  reader: Reader,
  source: unknown,
  container: HTMLElement,
  rootContainer: HTMLElement,
  openOptions: OpenOptions,
  ports: OpenReaderPorts,
) => {
  await registerFormatCapabilities(reader, openOptions.extension, ports.format)
  await applyStoredReaderTheme(reader, openOptions.extension, ports.theme.kv, ports.theme.ports)
  installOpenRenderer(reader, ports)
  await reader.open(source, container, rootContainer, openOptions)
}
