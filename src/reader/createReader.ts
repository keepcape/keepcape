import { AppConstants } from '@/AppConstants'
import { ColdStartReadingStore } from '@/bookshelf/coldStartReading'
import { getHostContext } from '@/hostContext'
import { DomNotifier } from '@/notifier/DomNotifier'
import { ReaderThemeProvider, resolveHostReaderThemeName } from '@/theme'
import { Options, PluginRegistry } from '@foxycape/core/kernal'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { SimpleIdProvider } from '@/mediaTypes/SimpleIdProvider'
import { createRemoteFileUrlProvider } from './RemoteFileUrlProvider'
import { WebFileUrlParser } from './WebFileUrlParser'

const registerInteractivePlugins = async () => {
    if (!PluginRegistry.has('keyboard-page-turning')) {
        const { KeyboardPageTurning } = await import('./plugins/KeyboardPageTurning')
        PluginRegistry.register('keyboard-page-turning', KeyboardPageTurning)
    }
    if (!PluginRegistry.has('wheel-page-turning')) {
        const { WheelPageTurning } = await import(
            '@foxycape/core/kernal/plugins/mouse/WheelPageTurning'
        )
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
    const fileUrlParser = context.fileUrlParser ?? new WebFileUrlParser(
        context.httpClient,
        context.internalUrlBuilder,
        context.locale,
    )
    const reader = ReaderHub.createReader(readerOptions, {
        device: context.device,
        locale: context.locale,
        httpClient: context.httpClient,
        internalUrlBuilder: context.internalUrlBuilder,
        fileUrlParser,
        simpleIdProvider: new SimpleIdProvider(fileUrlParser, context.globalWorker),
        fileUrlProvider: createRemoteFileUrlProvider(),
        notifier: new DomNotifier(),
    })
    const [
      { bindReadingProgress },
      { bindFormatSettings },
      { registerAllMediaTypes },
    ] = await Promise.all([
      import('@/storage/bindReadingProgress'),
      import('@/storage/bindFormatSettings'),
      import('@/mediaTypes/registerAll'),
    ])
    bindReadingProgress(reader, context.storage.readingProgress, () => context.account.getOwnerId(), context.storage.kv, {
      touchLastRead: async ({ simpleId, durationSeconds, progress }) => {
        const ownerId = await context.account.getOwnerId()
        const existing = await context.storage.resource.getBySimpleId(ownerId, simpleId)
        if (existing?.id == null) {
          return
        }
        const next = {
          ...existing,
          lastReadDate: Date.now(),
          duration: (existing.duration ?? 0) + Math.max(0, durationSeconds),
          ...(progress != null ? { progress } : {}),
        }
        await context.storage.resource.update(ownerId, next)
        try {
          await new ColdStartReadingStore(context.storage.kv).apply(ownerId, next)
        } catch {
          // The next full shelf load rewrites the index.
        }
      },
    })
    bindFormatSettings(reader, context.storage.kv)
    const themeProvider = new ReaderThemeProvider(() => reader.options.themeName)
    await themeProvider.initialize()
    reader.services.add('themeProvider', () => themeProvider)
    const contentTextColorAlpha = await registerAllMediaTypes(reader, context)
    themeProvider.setContentTextColorAlpha(contentTextColorAlpha)
    return reader
}
