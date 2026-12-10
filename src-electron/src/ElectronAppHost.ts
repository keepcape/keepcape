import { AppHost } from '@/AppHost'
import {
  bindAppUpdateInstaller,
  showDownloadedUpdate,
} from '@/app-shell/appUpdatePrompt'
import type { IFileImporter } from '@/bookshelf/import'
import type { IFileVisitor } from '@/fileVisitor'
import { GoogleDriveAuthError } from '@/bookshelf/google-drive/googleDriveAuth'
import { ensureGoogleDriveAccessToken } from '@/bookshelf/google-drive/googleDrive'
import { googleDrivePickerLocation } from '@/bookshelf/google-drive/googleDriveCallback'
import type { IHostContext, IHostCoreServices } from '@/IHostContext'
import type { PaymentPlatformName } from '@/payment/types'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { ISimpleIdProvider } from '@foxycape/core/kernal/services/identity/ISimpleIdProvider'
import type { IAppWindow } from '@/window/IAppWindow'
import type { IDevice } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { ApiBridgeKeys } from './ApiBridgeKeys'
import { CustomUrlOpener } from './CustomUrlOpener'
import { ElectronAppWindow } from './ElectronAppWindow'
import { ElectronDevice } from './ElectronDevice'
import { ElectronFileImporter } from './ElectronFileImporter'
import { ElectronFileVisitor } from './ElectronFileVisitor'
import { ElectronPay } from './ElectronPay'
import { HttpClientProxy } from './HttpClientProxy'

const desktopUpdateUrl = 'https://cdn.tiefeiying.com/keepcape/auto-updates'

export class ElectronAppHost extends AppHost {
  private httpProxy?: IHttpClient
  private electronDevice?: IDevice

  protected override async getHttpClient() {
    if (!this.httpProxy) {
      this.httpProxy = new HttpClientProxy()
    }
    return this.httpProxy
  }

  protected override async getDevice() {
    if (this.electronDevice) {
      return this.electronDevice
    }
    const localApi = window.localApi
    let machineId: string | undefined
    let osInfo: { platform?: string; version?: string; arch?: string } | undefined
    try {
      osInfo = await localApi.invoke(ApiBridgeKeys.GetOSInfoKey)
    } catch {
      // ignore
    }
    try {
      machineId = await localApi.invoke(ApiBridgeKeys.GetOSUUIDKey)
    } catch {
      // ignore
    }
    this.electronDevice = new ElectronDevice(machineId, osInfo)
    return this.electronDevice
  }

  protected override async createFileVisitor(services: IHostCoreServices): Promise<IFileVisitor> {
    return new ElectronFileVisitor(services.httpClient, services.storage.kv)
  }

  protected override async createFileImporter(
    fileVisitor: IFileVisitor,
    simpleIdProvider: ISimpleIdProvider,
  ): Promise<IFileImporter> {
    return new ElectronFileImporter(fileVisitor, simpleIdProvider)
  }

  protected override async createFileUrlParser(
    services: IHostCoreServices,
    fileVisitor: IFileVisitor,
  ): Promise<IFileUrlParser> {
    const { FileUrlParser } = await import('./FileUrlParser')
    const { FilePackageProvider } = await import('@/reader/FilePackageProvider')
    return new FileUrlParser(
      services.httpClient,
      services.internalUrlBuilder,
      services.locale,
      [],
      new FilePackageProvider({ apiClient: services.apiClient }),
      fileVisitor,
    )
  }

  protected override supportChooseDirectories() {
    return true
  }

  protected override createAppWindow(): IAppWindow {
    return new ElectronAppWindow()
  }

  protected override createUrlOpener() {
    return new CustomUrlOpener()
  }

  protected override createGoogleDrivePicker(): IHostContext['pickGoogleDriveFiles'] {
    return async (accessToken) => {
      let token = accessToken.trim()
      if (!token) {
        const access = await ensureGoogleDriveAccessToken()
        if (typeof access !== 'string') {
          throw new GoogleDriveAuthError()
        }
        token = access
      }
      const state = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
      const files = await window.localApi.invoke(
        ApiBridgeKeys.PickGoogleDriveKey,
        googleDrivePickerLocation(token, state),
        state,
      )
      return Array.isArray(files) ? files : null
    }
  }

  protected override createPayment(context: IHostContext): IHostContext['payment'] {
    const pay = new ElectronPay({
      apiClient: context.apiClient,
      account: context.account,
      appConfig: context.appConfig,
    })
    return {
      purchase: (platform, goodsId, skuId, options) =>
        pay.purchase(platform as PaymentPlatformName, goodsId, skuId, options),
      cancel: () => pay.cancel(),
      restoreCompletedTransactions: (products) => pay.restoreCompletedTransactions(products),
      listStorePrices: (products) => pay.listStorePrices(products),
      quoteStoreOfferPrice: (quote) => pay.quoteStoreOfferPrice(quote),
      isNative: context.device.getOS(true) === 'macos',
    }
  }

  protected override async onStarted(_context: IHostContext) {
    const localApi = window.localApi
    bindAppUpdateInstaller(() => localApi.invoke(ApiBridgeKeys.InstallUpdatePackageKey))
    localApi.on(ApiBridgeKeys.UpdatePackageDownloadedKey, (_event: unknown, info: { version?: string }) => {
      showDownloadedUpdate(info?.version ?? '')
    })
    await localApi.invoke('update-url', desktopUpdateUrl)
  }
}
