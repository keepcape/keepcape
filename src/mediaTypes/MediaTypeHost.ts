import type { CoreServiceMap, FileLoader, Reader, ServiceCollection } from '@foxycape/core/kernal'

export type MediaTypeHost = Reader | FileLoader

export const isReaderMediaHost = (host: MediaTypeHost): host is Reader => 'fileLoader' in host

export const getHostService = <K extends keyof CoreServiceMap>(
  host: MediaTypeHost,
  key: K,
  throwErrorIfNotFound?: boolean,
): Promise<CoreServiceMap[K] | undefined> =>
  (host.services as ServiceCollection<CoreServiceMap>).get(key, throwErrorIfNotFound)
