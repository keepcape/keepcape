import { HarmonyClipboard } from './HarmonyClipboard'
import { useNotifier } from '@/notifier/useNotifier'
import type { IDevice } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IOauthAuthorize } from '@/account/WebOauthAuthorize'
import type { INetdiskAuthorize } from '@/netdisk/INetdiskAuthorize'
import type { IFileImporter } from '@/resource'
import type { IClipboard, IFileVisitor } from '@/fileVisitor'
import type { IHostContext } from '@/IHostContext'
import type { IUrlOpener } from '@/urlHandlers/IUrlOpener'
import type { IAppWindow } from '@/window/IAppWindow'
import { AppHost } from '@/AppHost'
import { exitContentFullscreen } from '@/mediaTypes/html/renderer/exitContentFullscreen'
import { useMobileHistoryStack } from '@/composables/useMobileHistoryStack'
import {
  readPrivacyConsentAgreed,
  shouldShowPrivacyConsent,
  writePrivacyConsentAgreed,
} from '@/privacy/shouldShowPrivacyConsent'
import { HarmonyAppWindow } from './HarmonyAppWindow'
import {
  callHarmony,
  isHarmonyShell,
  onHarmonyEvent,
  type HarmonyInsets,
} from './HarmonyBridge'
import { HarmonyDevice } from './HarmonyDevice'
import { HarmonyOauthAuthorize } from './HarmonyOauthAuthorize'
import { HarmonyNetdiskAuthorize } from './HarmonyNetdiskAuthorize'
import { HarmonyPay } from './HarmonyPay'
import { HarmonyUrlOpener } from './HarmonyUrlOpener'
import { runHarmonyBack } from './harmonyBack'

const DRAG_STRIP_PX = 48
const DRAG_THRESHOLD_PX = 4
const incomingFileOpenWindowMs = 3000

const applyInsets = (insets: HarmonyInsets) => {
  const root = document.documentElement
  root.style.setProperty('--safe-area-inset-top', `${insets.top}px`)
  root.style.setProperty('--safe-area-inset-right', `${insets.right}px`)
  root.style.setProperty('--safe-area-inset-bottom', `${insets.bottom}px`)
  root.style.setProperty('--safe-area-inset-left', `${insets.left}px`)
}

const isInteractiveTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest('button, a, input, textarea, select, [role="button"]') != null

export class HarmonyAppHost extends AppHost {
  private harmonyDevice?: HarmonyDevice
  private harmonyHttp?: IHttpClient
  private harmonyFiles?: IFileVisitor
  private harmonyImporter?: IFileImporter
  private harmonyParser?: IFileUrlParser
  private harmonyClipboard?: IClipboard
  private harmonyUrlOpener?: IUrlOpener
  private harmonyOauth?: IOauthAuthorize
  private harmonyNetdisk?: INetdiskAuthorize
  private harmonyPayment?: IHostContext['payment']
  private desktop = false
  /** Dark when the reading surface behind the system bars is dark. Null follows the app theme. */
  private systemBarsContentDark: boolean | null = null
  private applySystemBars?: () => void
  private incomingFileOpens = new Map<string, number>()
  private harmonyPay?: HarmonyPay
  private privacyDeferred = false
  private privacyResume?: Promise<void>

  protected override async getHttpClient() {
    if (!isHarmonyShell()) {
      return super.getHttpClient()
    }
    if (!this.harmonyHttp) {
      const { HarmonyHttpClient } = await import('./HarmonyHttpClient')
      this.harmonyHttp = new HarmonyHttpClient()
    }
    return this.harmonyHttp
  }

  protected override async getDevice(): Promise<IDevice> {
    if (!isHarmonyShell()) {
      return super.getDevice()
    }
    if (!this.harmonyDevice) {
      this.harmonyDevice = new HarmonyDevice()
      this.privacyDeferred = await this.needsPrivacyConsent()
      await this.harmonyDevice.hydrate({ includeId: !this.privacyDeferred })
      this.desktop = this.harmonyDevice.getDeviceType() === 'desktop'
    }
    return this.harmonyDevice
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
        await callHarmony('exitApp').catch(() => undefined)
      },
    }
  }

  private needsPrivacyConsent = async () => {
    if (!isHarmonyShell()) {
      return false
    }
    if (readPrivacyConsentAgreed(this.privacyStorage())) {
      return false
    }
    try {
      const languageCode = this.harmonyDevice?.getLanguage() ?? ''
      return shouldShowPrivacyConsent({
        platform: 'harmony',
        languageCode,
        agreed: false,
      })
    } catch {
      return true
    }
  }

  private finishPrivacyConsent = async (context: IHostContext) => {
    writePrivacyConsentAgreed(this.privacyStorage())
    await this.harmonyDevice?.readStableId()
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

  protected override supportChooseDirectories() {
    return false
  }

  protected override async getFileVisitor(): Promise<IFileVisitor> {
    if (!this.harmonyFiles) {
      const { HarmonyFileVisitor } = await import('./HarmonyFileVisitor')
      const { bindRemoteDownload } = await import('@/cache/remoteDownloadSession')
      this.harmonyFiles = new HarmonyFileVisitor(
        await this.getHttpClient(),
        (await this.getStorage()).kv,
        await this.getOpfsWorker(),
        { trackDownload: bindRemoteDownload },
      )
    }
    return this.harmonyFiles
  }

  protected override createTtsFactory(): IHostContext['createTts'] {
    return async () => {
      const visitor = await this.getFileVisitor()
      const storage = await this.getStorage()
      const events = await this.getEvents()
      const locale = await this.getLocale(await this.getDevice(), await this.getHttpClient())
      const { createHarmonyTts } = await import('./createHarmonyTts')
      return createHarmonyTts(visitor, {
        storage: storage.kv,
        events,
        getText: (key, defaultText) => locale.getText(key, defaultText),
      })
    }
  }

  protected override async getFileImporter(): Promise<IFileImporter> {
    if (!this.harmonyImporter) {
      const { HarmonyFileImporter } = await import('./HarmonyFileImporter')
      this.harmonyImporter = new HarmonyFileImporter(
        await this.getFileVisitor(),
        await this.getSimpleIdProvider(),
      )
    }
    return this.harmonyImporter
  }

  protected override async getFileUrlParser(): Promise<IFileUrlParser> {
    if (!this.harmonyParser) {
      const { FileUrlParser } = await import('./FileUrlParser')
      const { FilePackageProvider } = await import('@/reader/FilePackageProvider')
      const httpClient = await this.getHttpClient()
      this.harmonyParser = new FileUrlParser(
        httpClient,
        await this.getInternalUrlBuilder(await this.getBaseUrl(), this.getPreventCacheHash()),
        await this.getLocale(await this.getDevice(), httpClient),
        [],
        new FilePackageProvider({ apiClient: await this.getApiClient() }),
        await this.getFileVisitor(),
      )
    }
    return this.harmonyParser
  }

  protected override async isWXAppInstalled() {
    return false
  }

  protected override usesEmbeddedOauth() {
    return isHarmonyShell()
  }

  protected override supportsPromotionCode() {
    return !isHarmonyShell()
  }

  protected override getUrlOpener(): IUrlOpener {
    if (!this.harmonyUrlOpener) {
      this.harmonyUrlOpener = new HarmonyUrlOpener()
    }
    return this.harmonyUrlOpener
  }

  protected override createRequestReview(): IHostContext['requestReview'] {
    return async () => {
      await callHarmony('openStoreReview')
    }
  }

  private ensureHarmonyPay = (context: IHostContext) => {
    if (!this.harmonyPay) {
      this.harmonyPay = new HarmonyPay({
        apiClient: context.apiClient,
        account: context.account,
        appConfig: context.appConfig,
      })
    }
    return this.harmonyPay
  }

  protected override getPayment(context: IHostContext): IHostContext['payment'] {
    if (!isHarmonyShell()) {
      return super.getPayment(context)
    }
    if (!this.harmonyPayment) {
      const pay = this.ensureHarmonyPay(context)
      this.harmonyPayment = {
        purchase: (platform, goodsId, skuId, options) => pay.purchase(platform, goodsId, skuId, options),
        cancel: () => pay.cancel(),
        restoreCompletedTransactions: (products) => pay.restoreCompletedTransactions(products),
        listStorePrices: (products) => pay.listStorePrices(products),
        canNative: (platform) => pay.canNative(platform),
        isNative: true,
      }
    }
    return this.harmonyPayment
  }

  protected override getClipboard(): IClipboard {
    if (!isHarmonyShell()) {
      return super.getClipboard()
    }
    if (!this.harmonyClipboard) {
      this.harmonyClipboard = new HarmonyClipboard()
    }
    return this.harmonyClipboard
  }

  protected override async getOauthAuthorize(): Promise<IOauthAuthorize> {
    if (!this.harmonyOauth) {
      const deps = await this.getAuthorizeDeps()
      this.harmonyOauth = new HarmonyOauthAuthorize({
        apiClient: deps.apiClient,
        account: deps.account,
        events: deps.events,
      })
    }
    return this.harmonyOauth
  }

  protected override async getNetdiskAuthorize(): Promise<INetdiskAuthorize> {
    if (!this.harmonyNetdisk) {
      const deps = await this.getAuthorizeDeps()
      this.harmonyNetdisk = new HarmonyNetdiskAuthorize({
        apiClient: deps.apiClient,
        credentials: await this.getNetdiskCredentials(),
      })
    }
    return this.harmonyNetdisk
  }

  protected override createAppWindow(): IAppWindow | undefined {
    if (!this.desktop) {
      return undefined
    }
    return new HarmonyAppWindow()
  }

  protected override async setSystemStatusBarHidden(hidden: boolean) {
    if (!isHarmonyShell() || this.desktop) {
      return
    }
    await callHarmony('setStatusBarHidden', { hidden }).catch(() => undefined)
  }

  protected override async setSystemBarsContentStyle(style: 'dark' | 'light' | null) {
    this.systemBarsContentDark = style === null ? null : style === 'dark'
    this.applySystemBars?.()
  }

  protected override async onStarted(context: IHostContext) {
    if (!isHarmonyShell()) {
      return
    }
    this.bindSystemBars(context)
    this.bindShellEvents(context)
    await callHarmony('watchOpenFile').catch(() => undefined)
    if (!this.desktop) {
      const insets = await callHarmony<HarmonyInsets>('getSafeInsets').catch(() => undefined)
      if (insets) {
        applyInsets(insets)
      }
    } else {
      this.bindWindowDrag()
    }
  }

  private bindSystemBars = (context: IHostContext) => {
    this.applySystemBars = () => {
      if (this.desktop) {
        return
      }
      const appDark =
        context.settings.getResolvedColorScheme(context.device.getOSThemeName()) === 'dark'
      const isDark = this.systemBarsContentDark ?? appDark
      void callHarmony('setStatusBarStyle', { style: isDark ? 'dark' : 'light' }).catch(() => undefined)
    }
    this.applySystemBars()
    context.settings.subscribe((change) => {
      if (change?.namespace && change.namespace !== 'appearance') {
        return
      }
      this.applySystemBars?.()
    })
  }

  private bindShellEvents = (context: IHostContext) => {
    let lastBack = 0
    onHarmonyEvent((event, payload) => {
      if (event === 'resume') {
        context.cloudSynchronizer.onAppForeground()
        return
      }
      if (event === 'safeInsets' && !this.desktop) {
        applyInsets(payload as HarmonyInsets)
        return
      }
      if (event === 'openFile') {
        void this.openIncomingFile(payload)
        return
      }
      if (event !== 'back') {
        return
      }
      void this.handleBack(context, () => lastBack, (value) => {
        lastBack = value
      })
    })
  }

  private openIncomingFile = async (payload: unknown) => {
    const record = payload && typeof payload === 'object' ? (payload as { uri?: unknown; name?: unknown }) : undefined
    const uri = typeof record?.uri === 'string' ? record.uri.trim() : ''
    if (!uri) {
      return
    }
    const now = Date.now()
    const openedAt = this.incomingFileOpens.get(uri) ?? 0
    if (now - openedAt < incomingFileOpenWindowMs) {
      return
    }
    this.incomingFileOpens.set(uri, now)
    const name = typeof record?.name === 'string' ? record.name.trim() : ''
    const { useBookshelfStore } = await import('@/stores/useBookshelfStore')
    const { toBookshelfPorts } = await import('@/bookshelf/IBookshelfPorts')
    const { isReadingBackgroundBusy } = await import('@/fulltext-translate/readingBackground/flight')
    const { getHostContext } = await import('@/hostContext')
    const { useWorkspaceStore } = await import('@/stores')
    await useBookshelfStore().openExternalFile(
      toBookshelfPorts(getHostContext(), {
        workspace: useWorkspaceStore(),
        isBookBusy: isReadingBackgroundBusy,
      }),
      uri,
      {
        fileName: name && name !== 'unknown' ? name : undefined,
        offerShelf: true,
      },
    )
  }

  private handleBack = async (
    context: IHostContext,
    readLast: () => number,
    writeLast: (value: number) => void,
  ) => {
    await runHarmonyBack({
      exitFullscreen: exitContentFullscreen,
      popHistoryLayer: () => useMobileHistoryStack().popHistoryLayer(),
      hasWorkspace: async () => {
        const { useWorkspaceStore } = await import('@/stores/useWorkspaceStore')
        return useWorkspaceStore().hasOpenedWorkspace
      },
      exitWorkspace: async () => {
        const { useWorkspaceStore } = await import('@/stores/useWorkspaceStore')
        await useWorkspaceStore().exitWorkspace()
      },
      exitApp: () => void callHarmony('exitApp').catch(() => undefined),
      notifyExit: () => {
        useNotifier().info(context.locale.getText('share_prompt_exit', '再按一次返回键，退出应用程序'))
      },
      now: () => Date.now(),
      readLast,
      writeLast,
    })
  }

  private bindWindowDrag = () => {
    let pending = false
    let startX = 0
    let startY = 0
    const stop = () => {
      pending = false
    }
    window.addEventListener('mousedown', (event) => {
      if (event.button !== 0 || event.clientY > DRAG_STRIP_PX) {
        return
      }
      if (isInteractiveTarget(event.target)) {
        return
      }
      pending = true
      startX = event.clientX
      startY = event.clientY
    })
    window.addEventListener('mousemove', (event) => {
      if (!pending || (event.buttons & 1) === 0) {
        return
      }
      const dx = event.clientX - startX
      const dy = event.clientY - startY
      if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
        return
      }
      pending = false
      void callHarmony('beginMove').catch(() => undefined)
    })
    window.addEventListener('mouseup', stop)
    window.addEventListener('blur', stop)
  }
}
