import type { IFileImporter } from '@/bookshelf/import'
import type { IFileVisitor } from '@/fileVisitor'
import type { HostServices } from '@/hostContext'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { ISimpleIdProvider } from '@foxycape/core/kernal/services/identity/ISimpleIdProvider'
import type { IAppWindow } from '@/window/IAppWindow'
import type { IDevice } from '@foxycape/core/kernal'
import { AppHost } from '@/AppHost'
import { TauriAppWindow } from './TauriAppWindow'
import { TauriDevice } from './TauriDevice'
import { TauriFileImporter } from './TauriFileImporter'
import { TauriFileVisitor } from './TauriFileVisitor'
import { TauriUrlOpener } from './TauriUrlOpener'

export class TauriAppHost extends AppHost {
  private tauriDevice?: IDevice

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
}
