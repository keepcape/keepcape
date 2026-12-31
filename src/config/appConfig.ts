import { AppConstants } from '@/AppConstants'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IInternalUrlBuilder } from '@foxycape/core/kernal/services/internalUrlBuilder/IInternalUrlBuilder'
import type { ApiSettings } from '@/api/IApiClient'
import { getConfig } from '@/network/getConfig'

/** JSON shape of `apiSettings` (functions are filled in at runtime). */
export type ApiSettingsFile = {
  endPoint?: string
  appId?: string | number
  apiVersion?: string
  camelcase?: boolean
  serverIsSupportCamelcase?: boolean
  /** Legacy typo from the old appsettings files. */
  serverIsSuppurtCamelcase?: boolean
  enableWasm?: boolean
  wasmSignerFilePath?: string
}

export type GoogleOauthConfigFile = {
  appId?: string
  apiKey?: string
  webClientId?: string
  iosClientId?: string
  iosServerClientId?: string
}

export type FacebookOauthConfigFile = {
  appId?: string
  clientToken?: string
}

export type AppleOauthConfigFile = {
  clientId?: string
  redirectUrl?: string
}

export type WeixinOauthConfigFile = {
  appId?: string
  universalLink?: string
}

export type DropboxOauthConfigFile = {
  enabled?: boolean
  appId?: string
}

export type OauthConfigFile = {
  google?: GoogleOauthConfigFile
  facebook?: FacebookOauthConfigFile
  apple?: AppleOauthConfigFile
  weixin?: WeixinOauthConfigFile
  dropbox?: DropboxOauthConfigFile
}

export type PaypalConfigFile = {
  clientId?: string
  environment?: string
}

export type ApplePaymentConfigFile = {
  appId?: string
}

export type PaymentConfigFile = {
  platforms?: string[]
  paypal?: PaypalConfigFile
  apple?: ApplePaymentConfigFile
}

export type GoogleFontsConfigFile = {
  apiKey?: string
  appId?: string
}

export type FontsConfigFile = {
  google?: GoogleFontsConfigFile
}

export type FeaturesConfigFile = {
  debug?: boolean
  disableContextMenu?: boolean
  enableFormatCodeBlock?: boolean
}

export type StoreReviewKind = 'cn-oem' | 'app-gallery'

export type StoreConfigFile = {
  reviewUrl?: string
  /** Mainland Android brand dispatch, or the Harmony AppGallery review dialog. */
  reviewKind?: StoreReviewKind
}

export type AppPackageConfigFile = {
  id?: string
  platform?: string
  group?: string
  arch?: string
  href?: string
}

/** Serializable slice of `config/appconfig.json`. */
export type AppConfigFile = {
  apiSettings?: ApiSettingsFile
  oauth?: OauthConfigFile
  payment?: PaymentConfigFile
  fonts?: FontsConfigFile
  features?: FeaturesConfigFile
  store?: StoreConfigFile
  appPackages?: AppPackageConfigFile[]
}

export const APP_CONFIG_DEFAULTS: AppConfigFile = {}

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value != null && !Array.isArray(value)

const mergeDeep = (base: Record<string, unknown>, overlay: Record<string, unknown>) => {
  const next: Record<string, unknown> = { ...base }
  for (const [key, value] of Object.entries(overlay)) {
    if (value === undefined) {
      continue
    }
    const current = next[key]
    if (isPlainObject(current) && isPlainObject(value)) {
      next[key] = mergeDeep(current, value)
      continue
    }
    next[key] = value
  }
  return next
}

const resolveGoogleFontsApiKey = (merged: AppConfigFile, fallback: string) => {
  const apiKey = merged.fonts?.google?.apiKey?.trim()
  return apiKey || fallback
}

export const mergeAppConfig = (base: AppConfigFile, overlay: AppConfigFile): AppConfigFile => {
  const fallback = base.fonts?.google?.apiKey?.trim() ?? ''
  const merged = mergeDeep(base, overlay) as AppConfigFile
  if (!merged.fonts?.google) {
    return merged
  }
  return {
    ...merged,
    fonts: {
      ...merged.fonts,
      google: {
        ...merged.fonts.google,
        apiKey: resolveGoogleFontsApiKey(merged, fallback),
      },
    },
  }
}

export const normalizeApiSettings = (
  file: ApiSettingsFile | undefined,
  runtime: {
    appVersion: string
    getSecret: () => Promise<string>
    getWasmSignerUrl?: (signerUrl: string) => Promise<string>
  },
): ApiSettings => {
  const source = file ?? {}
  let endPoint = typeof source.endPoint === 'string' ? source.endPoint.trim() : ''
  if (endPoint.endsWith('/')) {
    endPoint = endPoint.slice(0, -1)
  }
  return {
    endPoint,
    appId: source.appId == null || source.appId === '' ? '1' : String(source.appId),
    apiVersion: source.apiVersion?.trim() || '1.0',
    appVersion: runtime.appVersion,
    camelcase: source.camelcase ?? true,
    serverIsSupportCamelcase: source.serverIsSupportCamelcase ?? source.serverIsSuppurtCamelcase ?? true,
    enableWasm: source.enableWasm ?? true,
    wasmSignerFilePath: source.wasmSignerFilePath,
    getSecret: runtime.getSecret,
    getWasmSignerUrl: runtime.getWasmSignerUrl,
  }
}

export const loadAppConfig = async (
  httpClient: IHttpClient,
  internalUrlBuilder: IInternalUrlBuilder,
): Promise<AppConfigFile> => {
  const timestamp = Date.now()
  const baseUrl = await internalUrlBuilder.getAbsoluteUrl(`config/appconfig.json?t=${timestamp}`)
  const overlayUrl = import.meta.env.PROD
    ? await internalUrlBuilder.getAbsoluteUrl(`config/appconfig.production.json?t=${timestamp}`)
    : undefined
  const [base, overlay] = await Promise.all([
    getConfig<AppConfigFile>(httpClient, [baseUrl], {}),
    overlayUrl
      ? getConfig<AppConfigFile>(httpClient, [overlayUrl], {})
      : Promise.resolve({} as AppConfigFile),
  ])
  return mergeAppConfig(mergeAppConfig(APP_CONFIG_DEFAULTS, base ?? {}), overlay ?? {})
}

export const createRuntimeApiSettings = async (
  file: ApiSettingsFile | undefined,
  internalUrlBuilder: IInternalUrlBuilder,
  getSecret: () => Promise<string>,
) => {
  return normalizeApiSettings(file, {
    appVersion: AppConstants.version,
    getSecret,
    getWasmSignerUrl: async (signerUrl: string) => internalUrlBuilder.getAbsoluteUrl(signerUrl),
  })
}
