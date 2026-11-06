const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/
const LATIN = /[A-Za-z]/
const LANGUAGE_CODE_LIKE = /^[a-z]{2,3}(?:-[a-z0-9]+)*$/i

export type LanguageNameSource = {
  code?: string
  title?: string
  nativeTitle?: string
}

export const languageFamily = (code?: string) => {
  const normalized = (code ?? '').trim().toLowerCase().replaceAll('_', '-')
  if (!normalized) {
    return ''
  }
  return normalized.split('-')[0] ?? ''
}

export const isForeignBook = (bookLang?: string, uiLang?: string) => {
  const book = languageFamily(bookLang)
  const ui = languageFamily(uiLang)
  if (!book || !ui) {
    return false
  }
  return book !== ui
}

export const inferLanguageFromSample = (text?: string) => {
  const sample = (text ?? '').slice(0, 800)
  if (!sample.trim()) {
    return undefined
  }
  let cjk = 0
  let latin = 0
  for (const char of sample) {
    if (CJK.test(char)) {
      cjk += 1
    } else if (LATIN.test(char)) {
      latin += 1
    }
  }
  const total = cjk + latin
  if (total < 20) {
    return undefined
  }
  if (cjk / total >= 0.3) {
    return 'zh'
  }
  if (latin / total >= 0.5) {
    return 'en'
  }
  return undefined
}

export const resolveBookLanguage = (metadataLang?: string, sample?: string) => {
  const fromMeta = metadataLang?.trim()
  if (fromMeta) {
    return fromMeta
  }
  return inferLanguageFromSample(sample)
}

const SIMPLIFIED_CHINESE_CODES = new Set(['zh', 'zho', 'zh-hans', 'zh-cn', 'zh-sg'])
const TRADITIONAL_CHINESE_CODES = new Set(['zh-hant', 'zh-tw', 'zh-hk', 'zh-mo'])

const normalizeLanguageCode = (code?: string) =>
  (code ?? '').trim().toLowerCase().replaceAll('_', '-')

const isLanguageCodeLike = (value: string) => LANGUAGE_CODE_LIKE.test(value.trim())

const resolveChineseScript = (code: string) => {
  try {
    const script = new Intl.Locale(code).maximize().script
    if (script === 'Hans' || script === 'Hant') {
      return script
    }
  } catch {
    // Intl.Locale may reject unknown tags.
  }
  return ''
}

const isChineseDisplayCode = (code: string) => code === 'zh-cn' || code === 'zh-tw'

/** Canonicalize a language tag for OfferBar display (zh-hans → zh-cn, zh-hk → zh-tw). */
export const canonicalizeDisplayLanguageCode = (code?: string) => {
  const normalized = normalizeLanguageCode(code)
  if (!normalized) {
    return ''
  }
  if (SIMPLIFIED_CHINESE_CODES.has(normalized) || normalized.startsWith('zh-hans-')) {
    return 'zh-cn'
  }
  if (TRADITIONAL_CHINESE_CODES.has(normalized) || normalized.startsWith('zh-hant-')) {
    return 'zh-tw'
  }
  if (normalized === 'eng') {
    return 'en'
  }
  if (languageFamily(normalized) === 'zh') {
    const script = resolveChineseScript(normalized)
    if (script === 'Hant') {
      return 'zh-tw'
    }
    if (script === 'Hans') {
      return 'zh-cn'
    }
  }
  return normalized
}

const toIntlDisplayLanguageTag = (code: string) => {
  const canonical = canonicalizeDisplayLanguageCode(code)
  if (canonical === 'zh-cn') {
    return 'zh-Hans'
  }
  if (canonical === 'zh-tw') {
    return 'zh-Hant'
  }
  return languageFamily(canonical) || canonical
}

const pickLanguageLabel = (language?: LanguageNameSource) => {
  const nativeTitle = language?.nativeTitle?.trim()
  if (nativeTitle && !isLanguageCodeLike(nativeTitle)) {
    return nativeTitle
  }
  const title = language?.title?.trim()
  if (title && !isLanguageCodeLike(title)) {
    return title
  }
  return ''
}

const resolveLanguageRecord = (code: string, languages: LanguageNameSource[]) => {
  const canonical = canonicalizeDisplayLanguageCode(code)
  if (!canonical) {
    return undefined
  }
  const exact = languages.find((item) => canonicalizeDisplayLanguageCode(item.code) === canonical)
  if (exact) {
    return exact
  }
  if (isChineseDisplayCode(canonical)) {
    return undefined
  }
  const family = languageFamily(canonical)
  if (!family) {
    return undefined
  }
  return languages.find((item) => languageFamily(canonicalizeDisplayLanguageCode(item.code)) === family)
}

const displayNameFromIntl = (code: string, locale?: string) => {
  const displayTag = toIntlDisplayLanguageTag(code)
  if (!displayTag) {
    return ''
  }
  try {
    if (locale) {
      const fromLocale = new Intl.DisplayNames([locale], { type: 'language' }).of(displayTag)
      if (fromLocale && !isLanguageCodeLike(fromLocale)) {
        return fromLocale
      }
    }
    const autonym = new Intl.DisplayNames([displayTag], { type: 'language' }).of(displayTag)
    if (autonym && !isLanguageCodeLike(autonym)) {
      return autonym
    }
  } catch {
    // Intl.DisplayNames may reject unknown tags.
  }
  return ''
}

export const displayLanguageName = (
  code: string | undefined,
  languages: LanguageNameSource[] = [],
  locale?: string,
) => {
  const canonical = canonicalizeDisplayLanguageCode(code)
  const match = resolveLanguageRecord(canonical, languages)
  return pickLanguageLabel(match) || displayNameFromIntl(canonical, locale)
}
