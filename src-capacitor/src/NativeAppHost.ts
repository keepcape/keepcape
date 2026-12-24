import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor, type PluginListenerHandle } from '@capacitor/core'
import { Device } from '@capacitor/device'
import { StatusBar } from '@capacitor/status-bar'
import { SafeArea, SystemBarsStyle } from '@capacitor-community/safe-area'
import { NativeClipboard } from './NativeClipboard'
import { KeepcapeCapacitor } from 'keepcape-plugin'
import { useNotifier } from '@/notifier/useNotifier'
import type { IDevice } from '@foxycape/core/kernal'
import type { IFileImporter } from '@/resource'
import type { IClipboard } from '@/fileVisitor'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { INetdiskAuthorize } from '@/netdisk/INetdiskAuthorize'
import type { IHostContext } from '@/IHostContext'
import type { IUrlOpener } from '@/urlHandlers/IUrlOpener'
import { AppHost } from '@/AppHost'
import { NativeDevice } from './NativeDevice'
import { NativeFileImporter } from './NativeFileImporter'
import { NativeFileVisitor } from './NativeFileVisitor'
import { HttpClientProxy } from './HttpClientProxy'
import { NativeOauthAuthorize, type NativeOauthSettings } from './NativeOauthAuthorize'
import { NativeNetdiskAuthorize } from './NativeNetdiskAuthorize'
import type { PaymentPlatformName } from '@/payment/types'
import { NativePay } from './NativePay'
import { createNativeTts } from './createNativeTts'
import { NativeUrlOpener } from './NativeUrlOpener'
import { exitContentFullscreen } from '@/mediaTypes/html/renderer/exitContentFullscreen'
import {
  readPrivacyConsentAgreed,
  shouldShowPrivacyConsent,
  writePrivacyConsentAgreed,
} from '@/privacy/shouldShowPrivacyConsent'

const incomingFileOpenWindowMs = 3000

const isIncomingFileUrl = (url: string) => {
  const value = url.trim().toLowerCase()
  return value.startsWith('file:') || value.startsWith('content:')
}

export class NativeAppHost extends AppHost {
  private httpProxy?: HttpClientProxy
  private nativeDevice?: NativeDevice
  private nativeFiles?: NativeFileVisitor
  private nativeImporter?: IFileImporter
  private nativeParser?: IFileUrlParser
  private nativeClipboard?: IClipboard
  private nativeUrlOpener?: IUrlOpener
  private oauthSettings: NativeOauthSettings = {}
  private driveOauth?: NativeOauthAuthorize
  private nativeNetdisk?: INetdiskAuthorize
  private nativePayment?: IHostContext['payment']
  private incomingFileOpens = new Map<string, number>()
  /** False until the bookshelf mounts and can open a book without racing cold-start resume. */
  private shellReady = false
  private launchConsumed = false
  private openedIncoming = false
  private pendingIncoming: { uri: string; name?: string } | null = null
  /** Dark when the reading surface behind the system bars is dark. Null follows the app theme. */
  private systemBarsContentDark: boolean | null = null
  private applySystemBars?: () => void
  private privacyDeferred = false
  private privacyResume?: Promise<void>
  private consentBackHandle?: PluginListenerHandle
  private nativeListenersBound = false

  protected override async getHttpClient() {
    if (!this.httpProxy) {
      this.httpProxy = new HttpClientProxy()
    }
    return this.httpProxy
  }

  protected override async getDevice(): Promise<IDevice> {
    if (!this.nativeDevice) {
      this.nativeDevice = new NativeDevice()
      await this.nativeDevice.hydrate()
      this.privacyDeferred = await this.needsPrivacyConsent()
      if (!this.privacyDeferred) {
        await this.nativeDevice.readNativeId()
      }
    }
    return this.nativeDevice
  }

  protected override shouldDeferPrivacyStartup() {
    return this.privacyDeferred
  }

  protected override createPrivacyConsent(context: IHostContext): IHostContext['privacyConsent'] {
    return {
      agree: () => {
        if (!this.privacyResume) {
          this.privacyResume = this.finishPrivacyConsent(context).catch((error) => {
            this.privacyResume = undefined
            throw error
          })
        }
        return this.privacyResume
      },
      decline: async () => {
        await CapacitorApp.exitApp()
      },
    }
  }

  protected override async onPrivacyConsentPending() {
    this.consentBackHandle = await CapacitorApp.addListener('backButton', () => undefined)
  }

  private needsPrivacyConsent = async () => {
    if (Capacitor.getPlatform() !== 'android') {
      return false
    }
    if (readPrivacyConsentAgreed(this.privacyStorage())) {
      return false
    }
    try {
      const { value } = await Device.getLanguageCode()
      return shouldShowPrivacyConsent({
        platform: 'android',
        languageCode: value,
        agreed: false,
      })
    } catch {
      return true
    }
  }

  private finishPrivacyConsent = async (context: IHostContext) => {
    writePrivacyConsentAgreed(this.privacyStorage())
    await this.nativeDevice?.readNativeId()
    await this.consentBackHandle?.remove()
    this.consentBackHandle = undefined
    await this.resumeDeferredStartup(context)
    context.privacyConsent = undefined
  }

  private privacyStorage = (): Storage | undefined => {
    try {
      return globalThis.localStorage
    } catch {
      return undefined
    }
  }

  protected override async getBrowserName(): Promise<string> {
    const currentDevice = await this.getDevice()
    const os = currentDevice.getOS(true)
    return os == "ios" ? "Safari" : "";
  }

  protected override async getFileVisitor(): Promise<NativeFileVisitor> {
    if (!this.nativeFiles) {
      const { bindRemoteDownload } = await import('@/cache/remoteDownloadSession')
      this.nativeFiles = new NativeFileVisitor(await this.getHttpClient(), {
        trackDownload: bindRemoteDownload,
      })
    }
    return this.nativeFiles
  }

  protected override async getFileImporter(): Promise<IFileImporter> {
    if (!this.nativeImporter) {
      this.nativeImporter = new NativeFileImporter(
        await this.getFileVisitor(),
        await this.getSimpleIdProvider(),
      )
    }
    return this.nativeImporter
  }

  protected override async getFileUrlParser(): Promise<IFileUrlParser> {
    if (!this.nativeParser) {
      const { FileUrlParser } = await import('./FileUrlParser')
      const { FilePackageProvider } = await import('@/reader/FilePackageProvider')
      const httpClient = await this.getHttpClient()
      this.nativeParser = new FileUrlParser(
        httpClient,
        await this.getInternalUrlBuilder(await this.getBaseUrl(), this.getPreventCacheHash()),
        await this.getLocale(await this.getDevice(), httpClient),
        [],
        new FilePackageProvider({ apiClient: await this.getApiClient() }),
        await this.getFileVisitor(),
      )
    }
    return this.nativeParser
  }

  protected override supportChooseDirectories() {
    return false
  }

  protected override async isWXAppInstalled() {
    try {
      return (await KeepcapeCapacitor.isWXAppInstalled()).installed
    } catch {
      return false
    }
  }

  protected override async setSystemMenuDisabled(disabled: boolean) {
    await KeepcapeCapacitor.setSystemMenuDisabled({ disabled }).catch(() => undefined)
  }

  protected override async setSystemStatusBarHidden(hidden: boolean) {
    if (Capacitor.getPlatform() === 'ios') {
      await KeepcapeCapacitor.setSystemStatusBarHidden({ hidden }).catch(() => undefined)
      return
    }
    await (hidden ? StatusBar.hide() : StatusBar.show()).catch(() => undefined)
  }

  protected override async setSystemBarsContentStyle(style: 'dark' | 'light' | null) {
    this.systemBarsContentDark = style === null ? null : style === 'dark'
    this.applySystemBars?.()
  }

  protected override getClipboard(): IClipboard {
    if (!this.nativeClipboard) {
      this.nativeClipboard = new NativeClipboard()
    }
    return this.nativeClipboard
  }

  protected override async getOauthAuthorize(): Promise<NativeOauthAuthorize> {
    if (!this.driveOauth) {
      const deps = await this.getAuthorizeDeps()
      this.oauthSettings = {
        weiXinAppId: deps.fileConfig.oauth?.weixin?.appId,
        weixinUniversalLink: deps.fileConfig.oauth?.weixin?.universalLink,
        googleWebClientId: deps.fileConfig.oauth?.google?.webClientId,
        googleIOSClientId: deps.fileConfig.oauth?.google?.iosClientId,
        googleIOSServerClientId: deps.fileConfig.oauth?.google?.iosServerClientId,
        appleClientId: deps.fileConfig.oauth?.apple?.clientId,
        appleRedirectUrl: deps.fileConfig.oauth?.apple?.redirectUrl,
      }
      this.driveOauth = new NativeOauthAuthorize({
        apiClient: deps.apiClient,
        account: deps.account,
        events: deps.events,
        credentials: await this.getNetdiskCredentials(),
        httpClient: await this.getHttpClient(),
        device: await this.getDevice(),
        notifier: deps.notifier,
        settings: this.oauthSettings,
        registerDevice: deps.registerDevice,
      })
    }
    return this.driveOauth
  }

  protected override async getNetdiskAuthorize(): Promise<INetdiskAuthorize> {
    if (!this.nativeNetdisk) {
      const deps = await this.getAuthorizeDeps()
      this.nativeNetdisk = new NativeNetdiskAuthorize({
        apiClient: deps.apiClient,
        credentials: await this.getNetdiskCredentials(),
        notifier: deps.notifier,
        settings: {
          weiXinAppId: deps.fileConfig.oauth?.weixin?.appId,
          weixinUniversalLink: deps.fileConfig.oauth?.weixin?.universalLink,
          googleWebClientId: deps.fileConfig.oauth?.google?.webClientId,
          googleIOSClientId: deps.fileConfig.oauth?.google?.iosClientId,
          googleIOSServerClientId: deps.fileConfig.oauth?.google?.iosServerClientId,
          appleClientId: deps.fileConfig.oauth?.apple?.clientId,
          appleRedirectUrl: deps.fileConfig.oauth?.apple?.redirectUrl,
        },
      })
    }
    return this.nativeNetdisk
  }

  protected override usesEmbeddedOauth() {
    return true
  }

  protected override createGoogleDrivePicker(): IHostContext['pickGoogleDriveFiles'] {
    return async () => (await this.getOauthAuthorize()).pickGoogleDriveFiles()
  }

  protected override createTtsFactory(): IHostContext['createTts'] {
    return async () => {
      const visitor = await this.getFileVisitor()
      const storage = await this.getStorage()
      const events = await this.getEvents()
      const locale = await this.getLocale(await this.getDevice(), await this.getHttpClient())
      return createNativeTts(visitor, {
        storage: storage.kv,
        events,
        getText: (key, defaultText) => locale.getText(key, defaultText),
      })
    }
  }

  protected override getUrlOpener(): IUrlOpener {
    if (!this.nativeUrlOpener) {
      this.nativeUrlOpener = new NativeUrlOpener()
    }
    return this.nativeUrlOpener
  }

  protected override createRequestReview(): IHostContext['requestReview'] {
    return async () => {
      if (Capacitor.getPlatform() === 'android') {
        await KeepcapeCapacitor.openCnStoreReview()
        return
      }
      await KeepcapeCapacitor.requestReview()
    }
  }

  protected override createOpenLaunchFile(): IHostContext['openLaunchFile'] {
    return () => this.consumeLaunchFile()
  }

  protected override getPayment(context: IHostContext): IHostContext['payment'] {
    if (!this.nativePayment) {
      const pay = new NativePay({
        apiClient: context.apiClient,
        account: context.account,
        appConfig: context.appConfig,
      })
      this.nativePayment = {
        purchase: (platform, goodsId, skuId, options) =>
          pay.purchase(platform as PaymentPlatformName, goodsId, skuId, options),
        cancel: () => pay.cancel(),
        restoreCompletedTransactions: (products) => pay.restoreCompletedTransactions(products),
        listStorePrices: (products, platform) => pay.listStorePrices(products, platform),
        quoteStoreOfferPrice: (quote) => pay.quoteStoreOfferPrice(quote),
        isNative: true,
      }
    }
    return this.nativePayment
  }

  protected override async onStarted(_context: IHostContext) {
    if (!this.nativeListenersBound) {
      await this.bindNativeListeners(_context)
      this.nativeListenersBound = true
    }
  }

  private bindNativeListeners = async (context: IHostContext) => {
    let lastBack = 0
    await CapacitorApp.addListener('backButton', async (event) => {
      if (exitContentFullscreen()) {
        return
      }
      if (event?.canGoBack) {
        window.history.back()
        return
      }
      const { useWorkspaceStore } = await import('@/stores/useWorkspaceStore')
      const workspace = useWorkspaceStore()
      if (workspace.hasOpenedWorkspace) {
        await workspace.exitWorkspace()
        return
      }
      const now = Date.now()
      if (now - lastBack < 2000) {
        await CapacitorApp.exitApp()
        return
      }
      lastBack = now
      useNotifier().info(
        context.locale.getText('share_prompt_exit', '再按一次返回键，退出应用程序'),
      )
    })
    await KeepcapeCapacitor.addListener(
      'openFile',
      async (state: { uri: string; name: string; mimeType: string }) => {
        await this.deliverIncomingFile(state.uri, state.name)
      },
    )
    await CapacitorApp.addListener('appUrlOpen', async (event) => {
      await this.openIncomingFileUrl(event.url)
    })
    await CapacitorApp.addListener('resume', () => {
      context.cloudSynchronizer.onAppForeground()
    })
    this.applySystemBars = () => {
      const appDark =
        context.settings.getResolvedColorScheme(context.device.getOSThemeName()) === 'dark'
      const isDark = this.systemBarsContentDark ?? appDark
      void SafeArea.setSystemBarsStyle({
        style: isDark ? SystemBarsStyle.Dark : SystemBarsStyle.Light,
      })
        .then(() => KeepcapeCapacitor.clearSystemBarBackdrop())
        .catch(() => undefined)
    }
    this.applySystemBars()
    context.settings.subscribe((change) => {
      if (change?.namespace && change.namespace !== 'appearance') {
        return
      }
      this.applySystemBars?.()
    })
  }

  private consumeLaunchFile = async () => {
    if (this.launchConsumed) {
      return false
    }
    this.launchConsumed = true
    const pending = this.pendingIncoming
    this.pendingIncoming = null
    let opened = false
    if (pending) {
      this.shellReady = true
      opened = await this.deliverIncomingFile(pending.uri, pending.name)
    } else {
      const launchUrl = await CapacitorApp.getLaunchUrl().catch(() => undefined)
      const arrived = this.pendingIncoming
      this.pendingIncoming = null
      this.shellReady = true
      if (arrived) {
        opened = await this.deliverIncomingFile(arrived.uri, arrived.name)
      } else if (launchUrl?.url) {
        opened = await this.openIncomingFileUrl(launchUrl.url)
      }
    }
    return opened || this.openedIncoming
  }

  private openIncomingFileUrl = async (url: string) => {
    const incoming = url.trim()
    if (!isIncomingFileUrl(incoming)) {
      return false
    }
    const result = await KeepcapeCapacitor.openFile({ url: incoming }).catch(() => null)
    if (!result?.uri) {
      return false
    }
    return this.deliverIncomingFile(result.uri, result.name)
  }

  private deliverIncomingFile = async (uri: string, fileName?: string) => {
    const incoming = uri.trim()
    if (!incoming) {
      return false
    }
    if (!this.shellReady) {
      this.pendingIncoming = { uri: incoming, name: fileName }
      return false
    }
    const now = Date.now()
    const openedAt = this.incomingFileOpens.get(incoming) ?? 0
    if (now - openedAt < incomingFileOpenWindowMs) {
      return false
    }
    this.incomingFileOpens.set(incoming, now)
    this.openedIncoming = true
    await this.openNativeFile(incoming, fileName)
    return true
  }

  private openNativeFile = async (uri: string, fileName?: string) => {
    const { useBookshelfStore } = await import('@/stores/useBookshelfStore')
    const { toBookshelfPorts } = await import('@/bookshelf/IBookshelfPorts')
    const { isReadingBackgroundBusy } = await import('@/fulltext-translate/readingBackground/flight')
    const { getHostContext } = await import('@/hostContext')
    const { useWorkspaceStore } = await import('@/stores')
    const resolvedName = fileName && fileName !== 'unknown' ? fileName : undefined
    await useBookshelfStore().openExternalFile(
      toBookshelfPorts(getHostContext(), {
        workspace: useWorkspaceStore(),
        isBookBusy: isReadingBackgroundBusy,
      }),
      uri,
      {
        fileName: resolvedName,
        offerShelf: true,
      },
    )
  }
}
