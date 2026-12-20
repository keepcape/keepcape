import { type Options, type Reader } from '@foxycape/core/kernal'
import { ReaderHub } from '@foxycape/core/ReaderHub'
import { getHostContext, hasHostContext } from '../hostContext'
import { registerFormatCapabilities } from '../mediaTypes/registerFormatCapabilities'
import { createReaderInstance } from '../reader/createReader'
import { createOpenOptions } from '../reader/openSource'
import { applyStoredReaderTheme } from '../theme'
import type { MountReaderOptions, StartOptions } from './types'

export class AppClient {
    constructor(private readonly startOptions?: StartOptions) { }

    async createReader(options?: Options) {
        await this.ensureInitialized()
        return createReaderInstance(options, getHostContext())
    }

    async mountReader(
        container: HTMLElement,
        source: unknown,
        mountOptions?: MountReaderOptions,
    ) {
        const reader = await this.createReader(mountOptions?.options)
        const rootContainer = mountOptions?.rootContainer ?? container
        const openOptions = createOpenOptions(source, mountOptions?.openOptions)
        await registerFormatCapabilities(reader, openOptions.extension, getHostContext())
        const host = getHostContext()
        await applyStoredReaderTheme(reader, openOptions.extension, host.storage.kv, {
            settings: host.settings,
            device: host.device,
        })
        const previousOnRenderer = reader.onRenderer
        reader.onRenderer = async (renderer) => {
            await previousOnRenderer?.(renderer)
            const { prepareFulltextPreprocessIfEnabled } = await import(
                '../fulltext-translate/prepareFulltextPreprocess'
            )
            await prepareFulltextPreprocessIfEnabled(reader, getHostContext())
        }
        await reader.open(source, container, rootContainer, openOptions)
        return reader
    }

    async disposeReader(reader: Reader) {
        if (ReaderHub.getReader(reader.id)) {
            await ReaderHub.disposeReader(reader)
            return
        }
        await reader.dispose()
    }

    private isInitialized = false;

    async initialize() {
        if (this.isInitialized && hasHostContext()) {
            return getHostContext()
        }
        const host = this.startOptions?.host ?? new (await import('../WebAppHost')).WebAppHost()
        const context = await host.start()
        this.isInitialized = true
        return context
    }

    private async ensureInitialized() {
        if (this.isInitialized) {
            return
        }
        if (hasHostContext()) {
            this.isInitialized = true
            return
        }
        await this.initialize()
    }
}
