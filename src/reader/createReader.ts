import { AppConstants } from '@/AppConstants'
import { getHostContext } from '@/hostContext'
import { DomNotifier } from '@/notifier/DomNotifier'
import { ReaderThemeProvider, resolveHostReaderThemeName } from '@/theme'
import { Options, PluginRegistry } from '@foxycape/core/kernal'
import { WheelPageTurning } from '@foxycape/core/kernal/plugins/mouse/WheelPageTurning'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { SimpleIdProvider } from '@/mediaTypes/SimpleIdProvider'
import { bindFormatSettings } from '@/storage/bindFormatSettings'
import { bindReadingProgress } from '@/storage/bindReadingProgress'
import { FilePackageProvider } from './FilePackageProvider'
import { createRemoteFileUrlProvider } from './RemoteFileUrlProvider'

const registerInteractivePlugins = async () => {
    if (!PluginRegistry.has('keyboard-page-turning')) {
        const { KeyboardPageTurning } = await import('./plugins/KeyboardPageTurning')
        PluginRegistry.register('keyboard-page-turning', KeyboardPageTurning)
    }
    if (!PluginRegistry.has('wheel-page-turning')) {
        PluginRegistry.register('wheel-page-turning', WheelPageTurning)
    }
}

export const createReaderInstance = async (options?: Options) => {
    const context = getHostContext()
    const readerOptions = options ?? new Options()
    if (!options?.themeName) {
        readerOptions.themeName = resolveHostReaderThemeName()
    }
    if (!readerOptions.baseUrl) {
        readerOptions.baseUrl = context.baseUrl
    }
    if (!readerOptions.preventCacheHash) {
        readerOptions.preventCacheHash = context.preventCacheHash
    }
    if (!readerOptions.version) {
        readerOptions.version = AppConstants.version
    }
    await registerInteractivePlugins()
    const fileUrlParser = context.fileUrlParser
    const reader = ReaderHub.createReader(readerOptions, {
        device: context.device,
        locale: context.locale,
        httpClient: context.httpClient,
        internalUrlBuilder: context.internalUrlBuilder,
        fileUrlParser,
        simpleIdProvider: new SimpleIdProvider(fileUrlParser, context.globalWorker),
        fileUrlProvider: createRemoteFileUrlProvider(
            new FilePackageProvider({ apiClient: context.apiClient }),
        ),
        notifier: new DomNotifier(),
    })
    const { registerAllMediaTypes } = await import('@/mediaTypes/registerAll')
    bindReadingProgress(reader, context.storage.readingProgress, () => context.account.getOwnerId(), context.storage.kv, {
      touchLastRead: (input) => context.touchReadingProgress?.(input),
    })
    bindFormatSettings(reader, context.storage.kv)
    const themeProvider = new ReaderThemeProvider(() => reader.options.themeName)
    await themeProvider.initialize()
    reader.services.add('themeProvider', () => themeProvider)
    const contentTextColorAlpha = await registerAllMediaTypes(reader, context)
    themeProvider.setContentTextColorAlpha(contentTextColorAlpha)
    return reader
}
