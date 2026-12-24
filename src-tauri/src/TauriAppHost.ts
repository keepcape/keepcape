import { getBundleType } from '@tauri-apps/api/app'
import { invoke } from '@tauri-apps/api/core'
import { platform } from '@tauri-apps/plugin-os'
import type { IFileImporter } from '@/resource'
import { GoogleDriveAuthError } from '@/bookshelf/google-drive/googleDriveAuth'
import {
  googleDrivePickerLocation,
  readGoogleDriveCallback,
} from '@/bookshelf/google-drive/googleDriveCallback'
import type { IFileVisitor } from '@/fileVisitor'
import { WebOauthAuthorize, type IOauthAuthorize } from '@/account'
import type { INetdiskAuthorize } from '@/netdisk/INetdiskAuthorize'
import { WebNetdiskAuthorize } from '@/netdisk/WebNetdiskAuthorize'
import type { IHostContext } from '@/IHostContext'
import { DomNotifier } from '@/notifier/DomNotifier'
import type { IUrlOpener } from '@/urlHandlers/IUrlOpener'
import { OnlineTtsPlayer } from '@/services/tts/players/OnlineTtsPlayer'
import { TextToSpeech } from '@/services/tts/TextToSpeech'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IAppWindow } from '@/window/IAppWindow'
import type { IDevice } from '@foxycape/core/kernal'
import { bindAppUpdateInstaller, showDownloadedUpdate } from '@/app-shell/appUpdatePrompt'
import { selectLinuxAppPackageHref } from '@/updater/appPackageHref'
import { AppHost } from '@/AppHost'
import { TauriAppWindow } from './TauriAppWindow'
import { TauriDevice } from './TauriDevice'
import { TauriFileImporter } from './TauriFileImporter'
import { TauriFileVisitor } from './TauriFileVisitor'
import { closeOwnedPopup } from './closeAppPopups'
import { TauriEdgeTtsAudioProvider } from './TauriEdgeTtsAudioProvider'
import { TauriPay } from './TauriPay'
import { TauriUrlOpener } from './TauriUrlOpener'

export class TauriAppHost extends AppHost {
  private tauriDevice?: IDevice
  private tauriHttp?: IHttpClient
  private tauriFiles?: IFileVisitor
  private tauriImporter?: IFileImporter
  private tauriParser?: IFileUrlParser
  private tauriUrlOpener?: IUrlOpener
  private tauriOauth?: IOauthAuthorize
  private tauriNetdisk?: INetdiskAuthorize
  private tauriPayment?: IHostContext['payment']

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

  protected override async getBrowserName() {
    const os = (await this.getDevice()).getOS(true)
    if (os === 'macos' || os === 'ios') {
      return 'Safari'
    }
    return ''
  }

  protected override async getFileVisitor(): Promise<IFileVisitor> {
    if (!this.tauriFiles) {
      const { bindRemoteDownload } = await import('@/cache/remoteDownloadSession')
      this.tauriFiles = new TauriFileVisitor(
        await this.getHttpClient(),
        (await this.getStorage()).kv,
        { trackDownload: bindRemoteDownload },
      )
    }
    return this.tauriFiles
  }

  protected override async getFileImporter(): Promise<IFileImporter> {
    if (!this.tauriImporter) {
      this.tauriImporter = new TauriFileImporter(
        await this.getFileVisitor(),
        await this.getSimpleIdProvider(),
      )
    }
    return this.tauriImporter
  }

  protected override async getFileUrlParser(): Promise<IFileUrlParser> {
    if (!this.tauriParser) {
      const { FileUrlParser } = await import('./FileUrlParser')
      const { FilePackageProvider } = await import('@/reader/FilePackageProvider')
      const httpClient = await this.getHttpClient()
      this.tauriParser = new FileUrlParser(
        httpClient,
        await this.getInternalUrlBuilder(await this.getBaseUrl(), this.getPreventCacheHash()),
        await this.getLocale(await this.getDevice(), httpClient),
        [],
        new FilePackageProvider({ apiClient: await this.getApiClient() }),
        await this.getFileVisitor(),
      )
    }
    return this.tauriParser
  }

  protected override supportChooseDirectories() {
    return true
  }

  protected override createAppWindow(): IAppWindow {
    return new TauriAppWindow()
  }

  protected override getUrlOpener(): IUrlOpener {
    if (!this.tauriUrlOpener) {
      this.tauriUrlOpener = new TauriUrlOpener()
    }
    return this.tauriUrlOpener
  }

  protected override createTtsFactory(): IHostContext['createTts'] {
    if (platform() !== 'linux') {
      return undefined
    }
    return async () => {
      const storage = (await this.getStorage()).kv
      const events = await this.getEvents()
      const locale = await this.getLocale(await this.getDevice(), await this.getHttpClient())
      const edge = new TauriEdgeTtsAudioProvider(storage)
      if (!(await edge.initialize())) {
        throw new Error('Edge TTS is not available')
      }
      return new TextToSpeech({
        storage,
        events,
        notifier: new DomNotifier(),
        getText: (key, defaultText) => locale.getText(key, defaultText),
        audioProviders: [edge],
        players: [new OnlineTtsPlayer()],
      })
    }
  }

  protected override async getOauthAuthorize(): Promise<IOauthAuthorize> {
    if (!this.tauriOauth) {
      const deps = await this.getAuthorizeDeps()
      this.tauriOauth = new WebOauthAuthorize({
        apiClient: deps.apiClient,
        account: deps.account,
        events: deps.events,
        userSession: this.getUserSession(),
        openWindow: () => (typeof window === 'undefined' ? null : window.open('about:blank')),
        closeWindow: closeOwnedPopup,
      })
    }
    return this.tauriOauth
  }

  protected override async getNetdiskAuthorize(): Promise<INetdiskAuthorize> {
    if (!this.tauriNetdisk) {
      const deps = await this.getAuthorizeDeps()
      this.tauriNetdisk = new WebNetdiskAuthorize({
        apiClient: deps.apiClient,
        credentials: await this.getNetdiskCredentials(),
        openWindow: () => (typeof window === 'undefined' ? null : window.open('about:blank')),
        closeWindow: closeOwnedPopup,
      })
    }
    return this.tauriNetdisk
  }

  protected override getPayment(context: IHostContext): IHostContext['payment'] {
    if (!this.tauriPayment) {
      const pay = new TauriPay({
        apiClient: context.apiClient,
        account: context.account,
        appConfig: context.appConfig,
      })
      this.tauriPayment = {
        purchase: (platform, goodsId, skuId, options) => pay.purchase(platform, goodsId, skuId, options),
        cancel: () => pay.cancel(),
        restoreCompletedTransactions: (products) => pay.restoreCompletedTransactions(products),
        listStorePrices: (products) => pay.listStorePrices(products),
        isNative: import.meta.env.VITE_DISTRIBUTION === 'mas',
      }
    }
    return this.tauriPayment
  }

  protected override createGoogleDrivePicker(): IHostContext['pickGoogleDriveFiles'] {
    return async (accessToken) => {
      let token = accessToken.trim()
      if (!token) {
        const access = await this.googleDriveAccess()
        if (typeof access !== 'string') {
          throw new GoogleDriveAuthError()
        }
        token = access
      }
      const state = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`
      const callbackUrl = await invoke<string | null>('open_google_drive_picker', {
        url: googleDrivePickerLocation(token, state),
        state,
      })
      if (!callbackUrl) {
        return null
      }
      const parsed = readGoogleDriveCallback(callbackUrl)
      if (!parsed || parsed.state !== state) {
        return null
      }
      return parsed.files
    }
  }

  protected override async resolveAppPackageHref() {
    const device = await this.getDevice()
    if (device.getOS(true) !== 'linux') {
      return undefined
    }
    const bundle = await getBundleType()
    const format = bundle === 'deb' || bundle === 'rpm' ? bundle : undefined
    if (!format) {
      return undefined
    }
    const arch = device.getArch()
    if (arch !== 'x64' && arch !== 'arm64') {
      return undefined
    }
    const appConfig = await this.getAppConfig()
    return selectLinuxAppPackageHref(appConfig.appPackages, format, arch)
  }

  protected override async onStarted(_context: IHostContext) {
    if (import.meta.env.DEV || import.meta.env.VITE_DISTRIBUTION === 'mas') {
      return
    }
    if ((await this.getDevice()).getOS(true) === 'linux') {
      return
    }
    const storePackage = await invoke<boolean>('is_microsoft_store').catch((error: unknown) => {
      console.error('Failed to read store package flag', error)
      return false
    })
    if (storePackage) {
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
