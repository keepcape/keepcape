import type { Font } from '@foxycape/core/kernal'
import { Font as FontModel } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { APP_CONFIG_DEFAULTS } from '@/config/appConfig'
import { getHostContext, hasHostContext } from '@/hostContext'
import { ResponseCode } from '@/network/ApiConstants'
import type { IKVStorage } from '@/storage/IKVStorage'
import {
  clearGoogleFontSubsetIds,
  isGoogleFontsCacheFresh,
  loadGoogleFontSubsetIds,
  loadGoogleFontsCache,
  saveGoogleFontSubsetIds,
  saveGoogleFontsCache,
  type GoogleFontListItem,
} from './fontStorage'

export const GOOGLE_FONTS_CSS_API = 'https://fonts.googleapis.com/css2'
export const GOOGLE_FONTS_LIST_LIMIT = 100
export const GOOGLE_FONTS_LIST_TIMEOUT_MS = 2500
export const GOOGLE_FONTS_PROXY_TIMEOUT_MS = 15000
export const GOOGLE_FONTS_PROXY_PATH = '/reader/googlefonts/list'

type GoogleWebfontItem = {
  family?: string
  Family?: string
  variants?: string[]
  Variants?: string[]
}

type GoogleWebfontList = {
  items?: GoogleWebfontItem[]
  Items?: GoogleWebfontItem[]
}

type GoogleFontsProxyResult = {
  code?: number
  data?: GoogleWebfontList
  Data?: GoogleWebfontList
}

export type GoogleFontScriptOption = {
  id: string
  titleKey: string
  descriptionKey: string
  fallbackTitle: string
  fallbackDescription: string
  locales: string[]
}

export const DEFAULT_GOOGLE_FONT_SUBSET = 'latin'

export const GOOGLE_FONT_SCRIPT_OPTIONS: GoogleFontScriptOption[] = [
  {
    id: 'chinese-simplified',
    titleKey: 'reader.fontScriptChineseSimplified',
    descriptionKey: 'reader.fontScriptChineseSimplifiedHint',
    fallbackTitle: 'Chinese (Simplified)',
    fallbackDescription: 'For Simplified Chinese, such as Mainland China',
    locales: ['zh-cn', 'zh'],
  },
  {
    id: 'chinese-traditional',
    titleKey: 'reader.fontScriptChineseTraditional',
    descriptionKey: 'reader.fontScriptChineseTraditionalHint',
    fallbackTitle: 'Chinese (Traditional)',
    fallbackDescription: 'For Traditional Chinese, such as Taiwan',
    locales: ['zh-tw'],
  },
  {
    id: 'chinese-hongkong',
    titleKey: 'reader.fontScriptChineseHongkong',
    descriptionKey: 'reader.fontScriptChineseHongkongHint',
    fallbackTitle: 'Chinese (Hong Kong)',
    fallbackDescription: 'For Traditional Chinese used in Hong Kong and Macau',
    locales: ['zh-hk'],
  },
  {
    id: 'japanese',
    titleKey: 'reader.fontScriptJapanese',
    descriptionKey: 'reader.fontScriptJapaneseHint',
    fallbackTitle: 'Japanese',
    fallbackDescription: 'For Japanese',
    locales: ['ja', 'ja-jp'],
  },
  {
    id: 'korean',
    titleKey: 'reader.fontScriptKorean',
    descriptionKey: 'reader.fontScriptKoreanHint',
    fallbackTitle: 'Korean',
    fallbackDescription: 'For Korean',
    locales: ['ko', 'ko-kr'],
  },
  {
    id: DEFAULT_GOOGLE_FONT_SUBSET,
    titleKey: 'reader.fontScriptLatin',
    descriptionKey: 'reader.fontScriptLatinHint',
    fallbackTitle: 'Latin',
    fallbackDescription: 'For English and most Western European languages',
    locales: [],
  },
  {
    id: 'cyrillic',
    titleKey: 'reader.fontScriptCyrillic',
    descriptionKey: 'reader.fontScriptCyrillicHint',
    fallbackTitle: 'Cyrillic',
    fallbackDescription: 'For Russian and other Cyrillic languages',
    locales: ['ru', 'ru-ru'],
  },
  {
    id: 'arabic',
    titleKey: 'reader.fontScriptArabic',
    descriptionKey: 'reader.fontScriptArabicHint',
    fallbackTitle: 'Arabic',
    fallbackDescription: 'For Arabic and related languages',
    locales: ['ar', 'ar-sa'],
  },
  {
    id: 'vietnamese',
    titleKey: 'reader.fontScriptVietnamese',
    descriptionKey: 'reader.fontScriptVietnameseHint',
    fallbackTitle: 'Vietnamese',
    fallbackDescription: 'For Vietnamese',
    locales: ['vi', 'vi-vn'],
  },
  {
    id: 'thai',
    titleKey: 'reader.fontScriptThai',
    descriptionKey: 'reader.fontScriptThaiHint',
    fallbackTitle: 'Thai',
    fallbackDescription: 'For Thai',
    locales: ['th', 'th-th'],
  },
  {
    id: 'devanagari',
    titleKey: 'reader.fontScriptDevanagari',
    descriptionKey: 'reader.fontScriptDevanagariHint',
    fallbackTitle: 'Devanagari',
    fallbackDescription: 'For Hindi and other Devanagari languages',
    locales: ['hi', 'hi-in'],
  },
]

const GOOGLE_FONT_SCRIPT_IDS = new Set(GOOGLE_FONT_SCRIPT_OPTIONS.map((option) => option.id))

const SUBSET_BY_LOCALE: Record<string, string> = Object.fromEntries(
  GOOGLE_FONT_SCRIPT_OPTIONS.flatMap((option) => option.locales.map((locale) => [locale, option.id])),
)

export const isGoogleFontSubset = (value: string) => GOOGLE_FONT_SCRIPT_IDS.has(value)

export const localeToGoogleSubset = (language: string) => {
  const normalized = language.trim().replace(/_/g, '-').toLowerCase()
  if (!normalized) {
    return DEFAULT_GOOGLE_FONT_SUBSET
  }
  if (SUBSET_BY_LOCALE[normalized]) {
    return SUBSET_BY_LOCALE[normalized]
  }
  const prefix = normalized.split('-')[0]
  return SUBSET_BY_LOCALE[prefix] ?? DEFAULT_GOOGLE_FONT_SUBSET
}

export const normalizeGoogleFontSubsets = (subsets: string[], fallback = DEFAULT_GOOGLE_FONT_SUBSET) => {
  const unique: string[] = []
  for (const subset of subsets) {
    if (!isGoogleFontSubset(subset) || unique.includes(subset)) {
      continue
    }
    unique.push(subset)
  }
  return unique.length > 0 ? unique : [isGoogleFontSubset(fallback) ? fallback : DEFAULT_GOOGLE_FONT_SUBSET]
}

const keptGoogleFontSubsets = (subsets: string[], fallback = DEFAULT_GOOGLE_FONT_SUBSET) =>
  normalizeGoogleFontSubsets(subsets, fallback).filter((id) => subsets.includes(id))

export const loadSelectedGoogleFontSubsets = async (storage: IKVStorage) => {
  const stored = await loadGoogleFontSubsetIds(storage)
  if (stored.length === 0) {
    return []
  }
  return keptGoogleFontSubsets(stored)
}

export const saveSelectedGoogleFontSubsets = async (
  storage: IKVStorage,
  subsets: string[],
  defaultSubset: string,
) => {
  const normalized = keptGoogleFontSubsets(subsets, defaultSubset)
  const resolvedDefault = isGoogleFontSubset(defaultSubset) ? defaultSubset : DEFAULT_GOOGLE_FONT_SUBSET
  if (normalized.length === 0 || (normalized.length === 1 && normalized[0] === resolvedDefault)) {
    await clearGoogleFontSubsetIds(storage)
    return
  }
  await saveGoogleFontSubsetIds(storage, normalized)
}

export const mergeGoogleFonts = (lists: Font[][]) => {
  const seen = new Set<string>()
  const merged: Font[] = []
  for (const list of lists) {
    for (const font of list) {
      if (seen.has(font.family)) {
        continue
      }
      seen.add(font.family)
      merged.push(font)
    }
  }
  return merged
}

const toFontWeight = (variant: string) => {
  if (variant === 'regular' || variant === 'italic') {
    return 'normal'
  }
  if (variant.endsWith('italic')) {
    return variant.replace('italic', '')
  }
  if (variant === 'light') {
    return '300'
  }
  return variant
}

const toSupportedWeights = (variants: string[] | undefined) => {
  const mapped = new Set(
    (variants ?? []).map((variant) => {
      const weight = toFontWeight(variant)
      return weight === '700' ? 'bold' : weight
    }),
  )
  const preferred = ['300', 'normal', 'bold'].filter((weight) => mapped.has(weight))
  return preferred.length > 0 ? preferred : ['normal']
}

export const createGoogleFont = (family: string, variants?: string[]) => {
  const font = new FontModel(`google:${family}`, family, family, ['*'])
  font.source = 'google'
  font.cssApiUrl = GOOGLE_FONTS_CSS_API
  font.language = '*'
  font.supportedFontWeight = toSupportedWeights(variants)
  return font
}

const readItemFamily = (item: GoogleWebfontItem) => (item.family ?? item.Family)?.trim()

const readItemVariants = (item: GoogleWebfontItem) => item.variants ?? item.Variants

export const parseGoogleFontItems = (source: unknown): GoogleFontListItem[] => {
  if (!source || typeof source !== 'object') {
    return []
  }
  const list = source as GoogleWebfontList
  const rawItems = Array.isArray(list.items) ? list.items : Array.isArray(list.Items) ? list.Items : []
  const items: GoogleFontListItem[] = []
  for (const item of rawItems) {
    const family = readItemFamily(item)
    if (!family) {
      continue
    }
    items.push({
      family,
      variants: readItemVariants(item),
    })
    if (items.length >= GOOGLE_FONTS_LIST_LIMIT) {
      break
    }
  }
  return items
}

const fontsFromItems = (items: GoogleFontListItem[]) => items.map((item) => createGoogleFont(item.family, item.variants))

const resolveStorage = (storage?: IKVStorage) => {
  if (storage) {
    return storage
  }
  if (!hasHostContext()) {
    return undefined
  }
  return getHostContext().storage.kv
}

const resolveProxyEndPoint = (endPoint?: string) => {
  if (endPoint && endPoint.trim()) {
    return endPoint.replace(/\/+$/, '')
  }
  if (hasHostContext()) {
    const configured = getHostContext().apiClient.apiSettings.endPoint
    if (configured?.trim()) {
      return configured.replace(/\/+$/, '')
    }
  }
  return ''
}

const resolveGoogleFontsApiKey = () => {
  if (hasHostContext()) {
    const configured = getHostContext().appConfig.fonts?.google?.apiKey?.trim()
    if (configured) {
      return configured
    }
  }
  return APP_CONFIG_DEFAULTS.fonts?.google?.apiKey?.trim() || ''
}

const buildGoogleListUrl = (subset: string) => {
  const url = new URL('https://www.googleapis.com/webfonts/v1/webfonts')
  url.searchParams.set('key', resolveGoogleFontsApiKey())
  url.searchParams.set('sort', 'popularity')
  url.searchParams.set('capability', 'WOFF2')
  url.searchParams.set('subset', subset)
  return url.toString()
}

const buildProxyListUrl = (endPoint: string, subset: string) => {
  const url = new URL(`${endPoint}${GOOGLE_FONTS_PROXY_PATH}`)
  url.searchParams.set('subset', subset)
  url.searchParams.set('sort', 'popularity')
  url.searchParams.set('limit', String(GOOGLE_FONTS_LIST_LIMIT))
  return url.toString()
}

const fetchJson = async (httpClient: IHttpClient, url: string, timeout: number) => {
  return await httpClient.get(url, { responseType: 'json', timeout })
}

const fetchFromGoogle = async (httpClient: IHttpClient, subset: string) => {
  const data = await fetchJson(httpClient, buildGoogleListUrl(subset), GOOGLE_FONTS_LIST_TIMEOUT_MS)
  return parseGoogleFontItems(data)
}

const fetchFromProxy = async (httpClient: IHttpClient, subset: string, proxyEndPoint?: string) => {
  const endPoint = resolveProxyEndPoint(proxyEndPoint)
  if (!endPoint) {
    return []
  }
  const url = buildProxyListUrl(endPoint, subset)
  const data = (await fetchJson(httpClient, url, GOOGLE_FONTS_PROXY_TIMEOUT_MS)) as GoogleFontsProxyResult
  if (data?.code != null && data.code !== ResponseCode.Success) {
    return []
  }
  return parseGoogleFontItems(data?.data ?? data?.Data ?? data)
}

export type ListGoogleFontsOptions = {
  storage?: IKVStorage
  proxyEndPoint?: string
  now?: number
}

export const listGoogleFontsBySubset = async (
  httpClient: IHttpClient,
  subset: string,
  options?: ListGoogleFontsOptions,
): Promise<Font[]> => {
  const resolved = isGoogleFontSubset(subset) ? subset : DEFAULT_GOOGLE_FONT_SUBSET
  const storage = resolveStorage(options?.storage)
  const now = options?.now ?? Date.now()
  const cached = storage ? await loadGoogleFontsCache(storage, resolved) : undefined
  if (cached && isGoogleFontsCacheFresh(cached, now) && cached.items.length > 0) {
    return fontsFromItems(cached.items)
  }

  let items: GoogleFontListItem[] = []
  try {
    items = await fetchFromGoogle(httpClient, resolved)
  } catch {
    items = []
  }
  if (items.length === 0) {
    try {
      items = await fetchFromProxy(httpClient, resolved, options?.proxyEndPoint)
    } catch {
      items = []
    }
  }

  if (items.length > 0) {
    if (storage) {
      await saveGoogleFontsCache(storage, resolved, items)
    }
    return fontsFromItems(items)
  }

  if (cached && cached.items.length > 0) {
    return fontsFromItems(cached.items)
  }
  return []
}

export const listGoogleFontsBySubsets = async (
  httpClient: IHttpClient,
  subsets: string[],
  options?: ListGoogleFontsOptions,
): Promise<Font[]> => {
  const resolved = normalizeGoogleFontSubsets(subsets)
  const lists = await Promise.all(resolved.map((subset) => listGoogleFontsBySubset(httpClient, subset, options)))
  return mergeGoogleFonts(lists)
}

export const listGoogleFonts = async (
  httpClient: IHttpClient,
  language: string,
  options?: ListGoogleFontsOptions,
): Promise<Font[]> => {
  return listGoogleFontsBySubset(httpClient, localeToGoogleSubset(language), options)
}
