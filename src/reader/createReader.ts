import { AppConstants } from '@/AppConstants'
import { DomNotifier } from '@/notifier/DomNotifier'
import { ReaderThemeProvider, resolveHostReaderThemeName, type ReaderThemePorts } from '@/theme'
import { Options, PluginRegistry, type IDevice, type ILocale } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IInternalUrlBuilder } from '@foxycape/core/kernal/services/internalUrlBuilder/IInternalUrlBuilder'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import { WheelPageTurning } from '@foxycape/core/kernal/plugins/mouse/WheelPageTurning'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { SimpleIdProvider } from '@/fileVisitor/SimpleIdProvider'
import { bindFormatSettings } from '@/storage/bindFormatSettings'
import { bindReadingProgress } from '@/storage/bindReadingProgress'
import type { IApiClient } from '@/api/IApiClient'
import type { IOwner } from '@/identity/IOwner'
import type { IStorage } from '@/storage/IStorage'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import { FilePackageProvider } from './FilePackageProvider'
import { createRemoteFileUrlProvider } from './RemoteFileUrlProvider'

export type CreateReaderPorts = {
  baseUrl: string
  preventCacheHash: string
  device: IDevice
  locale: ILocale
  httpClient: IHttpClient
  internalUrlBuilder: IInternalUrlBuilder
  fileUrlParser: IFileUrlParser
  globalWorker: IGlobalWorker
  apiClient: IApiClient
  storage: Pick<IStorage, 'readingProgress' | 'kv' | 'resource'>
  owner: IOwner
  settings: ReaderThemePorts['settings']
  touchReadingProgress?: (input: {
    simpleId: string
    durationSeconds: number
    progress?: number
  }) => Promise<void>
}

const registerInteractivePlugins = async () => {
    if (!PluginRegistry.has('keyboard-page-turning')) {
        const { KeyboardPageTurning } = await import('./plugins/KeyboardPageTurning')
        PluginRegistry.register('keyboard-page-turning', KeyboardPageTurning)
    }
    if (!PluginRegistry.has('wheel-page-turning')) {
        PluginRegistry.register('wheel-page-turning', WheelPageTurning)
    }
}

export const createReaderInstance = async (options?: Options, ports?: CreateReaderPorts) => {
    if (!ports) {
        throw new Error('AppHost has not been started. Call start() first.')
    }
    const readerOptions = options ?? new Options()
    if (!options?.themeName) {
        readerOptions.themeName = resolveHostReaderThemeName({
          settings: ports.settings,
          device: ports.device,
        })
    }
    if (!readerOptions.baseUrl) {
        readerOptions.baseUrl = ports.baseUrl
    }
    if (!readerOptions.preventCacheHash) {
        readerOptions.preventCacheHash = ports.preventCacheHash
    }
    if (!readerOptions.version) {
        readerOptions.version = AppConstants.version
    }
    await registerInteractivePlugins()
    const fileUrlParser = ports.fileUrlParser
    const reader = ReaderHub.createReader(readerOptions, {
        device: ports.device,
        locale: ports.locale,
        httpClient: ports.httpClient,
        internalUrlBuilder: ports.internalUrlBuilder,
        fileUrlParser,
        simpleIdProvider: new SimpleIdProvider(fileUrlParser, ports.globalWorker),
        fileUrlProvider: createRemoteFileUrlProvider(
            new FilePackageProvider({ apiClient: ports.apiClient }),
            { storage: ports.storage, owner: ports.owner },
        ),
        notifier: new DomNotifier(),
    })
    bindReadingProgress(reader, ports.storage.readingProgress, () => ports.owner.getOwnerId(), ports.storage.kv, {
      touchLastRead: (input) => ports.touchReadingProgress?.(input),
    })
    bindFormatSettings(reader, ports.storage.kv)
    const themeProvider = new ReaderThemeProvider(() => reader.options.themeName)
    await themeProvider.initialize()
    reader.services.add('themeProvider', () => themeProvider)
    return reader
}
