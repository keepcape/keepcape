import type { IFileImporter } from '@/bookshelf/import'
import type { IFileVisitor } from '@/fileVisitor'
import type { HostContext, HostServices } from '@/hostContext'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { ISimpleIdProvider } from '@foxycape/core/kernal/services/identity/ISimpleIdProvider'
import type { IAppWindow } from '@/window/IAppWindow'
import type { IDevice } from '@foxycape/core/kernal'
import { bindAppUpdateInstaller, showDownloadedUpdate } from '@/app-shell/appUpdatePrompt'
import { AppHost } from '@/AppHost'
import { TauriAppWindow } from './TauriAppWindow'
import { TauriDevice } from './TauriDevice'
import { TauriFileImporter } from './TauriFileImporter'
import { TauriFileVisitor } from './TauriFileVisitor'
import { TauriUrlOpener } from './TauriUrlOpener'

export class TauriAppHost extends AppHost {
  private tauriDevice?: IDevice
  private tauriHttp?: IHttpClient

  protected override async getHttpClient() {
    if (!this.tauriHttp) {
      const { TauriHttpClient } = await import('./TauriHttpClient')
      this.tauriHttp = new TauriHttpClient()
    }
    return this.tauriHttp
  }

  protected override async getDevice() {
    if (!this.tauriDevice) {
      this.tauriDevice = new TauriDevice()
    }
    return this.tauriDevice
  }

  protected override async createFileVisitor(services: HostServices): Promise<IFileVisitor> {
    return new TauriFileVisitor(services.httpClient, services.storage.kv)
  }

  protected override async createFileImporter(
    fileVisitor: IFileVisitor,
    simpleIdProvider: ISimpleIdProvider,
  ): Promise<IFileImporter> {
    return new TauriFileImporter(fileVisitor, simpleIdProvider)
  }

  protected override async createFileUrlParser(services: HostServices): Promise<IFileUrlParser> {
    const { FileUrlParser } = await import('./FileUrlParser')
    return new FileUrlParser(services.httpClient, services.internalUrlBuilder, services.locale)
  }

  protected override supportChooseDirectories() {
    return true
  }

  protected override createAppWindow(): IAppWindow {
    return new TauriAppWindow()
  }

  protected override createUrlOpener() {
    return new TauriUrlOpener()
  }

  protected override async onStarted(_context: HostContext) {
    if (import.meta.env.DEV) {
      return
    }
    const { check } = await import('@tauri-apps/plugin-updater')
    const { relaunch } = await import('@tauri-apps/plugin-process')
    let update: Awaited<ReturnType<typeof check>>
    try {
      update = await check()
    } catch (error) {
      console.error('Failed to check for updates', error)
      return
    }
    if (!update) {
      return
    }
    try {
      await update.download()
    } catch (error) {
      console.error('Failed to download update', error)
      await update.close()
      return
    }
    bindAppUpdateInstaller(async () => {
      await update.install()
      await relaunch()
    })
    showDownloadedUpdate(update.version)
  }
}
