import type { IDevice, IEventEmitter, IFontLoader, ILocale } from '@foxycape/core/kernal'
import type { ICrypto } from '@foxycape/core/kernal/crypto/ICrypto'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IInternalUrlBuilder } from '@foxycape/core/kernal/services/internalUrlBuilder/IInternalUrlBuilder'
import type { IFileUrlParser } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IFileImporter } from './bookshelf/import'
import type { IFileVisitor } from './fileVisitor'
import type { IApiClient } from './api/IApiClient'
import type { AppSettings } from './settings'
import type { IStorage } from './storage/IStorage'
import type { AiQuota, IAccount, IPassport, VerifyCode } from './account'
import type { IGlobalWorker } from './workers'
import type { IOssUploader } from './oss'
import type { IObjectBackend } from './object-store'
import type { CloudDataSynchronizer, CloudSyncSettingsStore } from './cloud'
import type { IAppWindow } from './window/IAppWindow'
import type { ITextToSpeech } from './services/tts/ITextToSpeech'
import type { AppConfigFile } from './config/appConfig'
import type {
  PaymentCatalogProduct,
  PaymentPlatformName,
  PaymentPurchaseOptions,
  StoreDisplayPrice,
  StoreOfferQuote,
} from './payment/types'
import type { Ref } from 'vue'
import type { IUrlOpener } from './urlHandlers/IUrlOpener'
import type { IFontActivator } from './services/font/IFontActivator'

/** Android simplified-Chinese privacy gate. Absent on hosts that do not ask. */
export type PrivacyConsentGate = {
  isPending: Ref<boolean>
  agree: () => Promise<void>
  decline: () => Promise<void>
}

export interface HostServices {
  httpClient: IHttpClient
  apiClient: IApiClient
  storage: IStorage
  account: IAccount
  passport: IPassport
  verifyCode: VerifyCode
  aiQuota: AiQuota
  events: IEventEmitter
  internalUrlBuilder: IInternalUrlBuilder
  device: IDevice
  locale: ILocale
  crypto: ICrypto
  baseUrl: string
  preventCacheHash: string
  isWXAppInstalled: () => Promise<boolean>
  appConfig: AppConfigFile
  registerDevice: () => Promise<void>
}

export interface HostContext extends HostServices {
  settings: AppSettings
  globalWorker: IGlobalWorker
  fileVisitor: IFileVisitor
  fileImporter: IFileImporter
  fileUrlParser: IFileUrlParser
  /** Whether the host can pick local directories (web: File System Access API). */
  supportChooseDirectories: () => boolean
  /** Whether checkout can apply a referral code. False on stores without offer pricing. */
  supportsPromotionCode: () => boolean
  /** Shared font catalog. Usage scenarios keep their own current font. */
  fontLoader: IFontLoader
  /** Shared font activation. Imported font blob URLs live on this instance. */
  fontActivator: IFontActivator
  /** Native window chrome. Present only in desktop hosts such as Electron. */
  appWindow?: IAppWindow
  /** Hide or restore the OS text-selection menu (native hosts). */
  setSystemMenuDisabled?: (disabled: boolean) => Promise<void>
  /** Hide or restore the OS status bar while reading (native hosts). */
  setSystemStatusBarHidden?: (hidden: boolean) => Promise<void>
  /**
   * Override the OS status-bar icon style while a surface covers the bars.
   * `dark` means the surface is dark (light icons). `null` follows the app theme.
   */
  setSystemBarsContentStyle?: (style: 'dark' | 'light' | null) => Promise<void>
  /** Copy an image onto the system clipboard (native hosts). */
  copyImageToClipboard?: (data: Blob) => Promise<void>
  /** Host-specific TTS factory (native player + notification metadata). */
  createTts?: () => Promise<ITextToSpeech>
  /** Native in-app review (Play / App Store). Store URL fallback is handled in JS. */
  requestReview?: () => Promise<void>
  /** Native shells authorize netdisk accounts in the in-app WebView. */
  usesEmbeddedOauth?: boolean
  /**
   * Opens the Google Drive file picker outside the app page.
   * Mobile shells use Google's authorization picker and ignore the access token.
   * Desktop shells pass the token to the hosted picker page.
   * Resolves to the picked documents, or null when the user leaves without choosing.
   */
  pickGoogleDriveFiles?: (
    accessToken: string,
  ) => Promise<{ id?: string; name?: string; sizeBytes?: number | string }[] | null>
  oss: IOssUploader
  objectBackend: IObjectBackend
  cloudSyncSettings: CloudSyncSettingsStore
  cloudSynchronizer: CloudDataSynchronizer
  /** Opens http(s) pages. Each host supplies its own implementation. */
  urlOpener: IUrlOpener
  /**
   * Linux deb/rpm download for the running package, or the public download page
   * when the format and architecture are known but no configured package matches.
   * Other hosts leave this unset.
   */
  resolveAppPackageHref?: () => Promise<string | undefined>
  /**
   * Opens the file that launched the native app, once the bookshelf is mounted.
   * Returns true when that file was opened. Web hosts leave this unset.
   */
  openLaunchFile?: () => Promise<boolean>
  /**
   * Set only while Android must show the privacy consent dialog.
   * Bookshelf, cold start, device id, account, and cloud sync wait on `agree`.
   */
  privacyConsent?: PrivacyConsentGate
  /** Host payment adapter (web wallets or native IAP). */
  payment?: {
    purchase: (
      platform: string,
      goodsId: string,
      skuId: string,
      options?: PaymentPurchaseOptions,
    ) => Promise<unknown>
    cancel?: () => void
    restoreCompletedTransactions?: (products?: PaymentCatalogProduct[]) => Promise<boolean>
    listStorePrices?: (
      products: PaymentCatalogProduct[],
      platform?: PaymentPlatformName,
    ) => Promise<StoreDisplayPrice[]>
    quoteStoreOfferPrice?: (quote: StoreOfferQuote) => Promise<StoreDisplayPrice | null>
    isNative?: boolean
    /** True when this device can launch the platform's native checkout. */
    canNative?: (platform: string) => Promise<boolean>
    /** Alipay website checkout is opened by the host, so the page must not call window.open. */
    embedAlipayPage?: boolean
  }
}

let currentContext: HostContext | undefined

export const getHostContext = () => {
  if (!currentContext) {
    throw new Error('AppHost has not been started. Call start() first.')
  }
  return currentContext
}

export const hasHostContext = () => currentContext != null

export const setHostContext = (context: HostContext) => {
  currentContext = context
}

export const joinHostAssetUrl = (path: string) => {
  if (!hasHostContext()) {
    return path.replace(/^\//, '')
  }
  const baseUrl = getHostContext().baseUrl
  const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`
  return `${normalizedBase}${path.replace(/^\//, '')}`
}
