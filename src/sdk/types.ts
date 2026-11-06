import type { AppHost } from '../AppHost'
import type { OpenOptions, Options } from '@foxycape/core/kernal'

export type StartOptions = {
    host?: AppHost
}

export type MountReaderOptions = {
    options?: Options
    openOptions?: OpenOptions
    rootContainer?: HTMLElement
}
