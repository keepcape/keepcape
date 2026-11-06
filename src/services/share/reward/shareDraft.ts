import { asApiResult } from '@/account'
import type { IApiClient } from '@/network'

export const SHARE_PAGE_URL = 'https://keepcape.com'
const SHARE_DRAFT_KEY = 'keepcape-share-draft'
const SHARE_PRODUCT = 'keepcape'

type ShareDraftCache = Record<string, string>

const readShareDraftCache = (): ShareDraftCache => {
  if (typeof localStorage === 'undefined') {
    return {}
  }
  try {
    const raw = localStorage.getItem(SHARE_DRAFT_KEY)
    if (!raw) {
      return {}
    }
    const parsed = JSON.parse(raw) as unknown
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }
    return parsed as ShareDraftCache
  } catch {
    return {}
  }
}

export const readCachedShareDraft = (locale: string) => {
  const text = readShareDraftCache()[locale]
  return typeof text === 'string' ? text.trim() : ''
}

export const writeCachedShareDraft = (locale: string, text: string) => {
  if (typeof localStorage === 'undefined') {
    return
  }
  try {
    const cache = readShareDraftCache()
    cache[locale] = text
    localStorage.setItem(SHARE_DRAFT_KEY, JSON.stringify(cache))
  } catch {
    // 隐私模式或配额不足时忽略，下次打开再生成
  }
}

export const presetShareText = (locale: string) => {
  const normalized = locale.trim().replace(/_/g, '-').toLowerCase()
  if (normalized === 'zh-tw' || normalized.startsWith('zh-tw-')) {
    return '讀到不懂的地方，我選中這一段，按上下文講明白，弄懂了再往下讀。Keepcape。'
  }
  if (normalized.startsWith('zh')) {
    return '读到不懂的地方，我选中这一段，按上下文讲明白，弄懂了再往下读。Keepcape。'
  }
  return 'When a passage stops me, I select it and it makes that part clear from the context, then I read on. Keepcape.'
}

export const stripShareUrls = (text: string, pageUrl = SHARE_PAGE_URL) => {
  const address = pageUrl.replace(/\/$/, '')
  const stripped = (address ? text.split(address).join('') : text)
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/\s+([。！？.!?，,])/g, '$1')
    .trim()
  return stripped
}

export const ensureBrandName = (text: string, locale: string) => {
  const cleaned = text.replace(/^["“”']+|["“”']+$/g, '').trim()
  if (/keepcape/i.test(cleaned)) {
    return cleaned
  }
  const sentence = cleaned.replace(/[。．.!?！？]\s*$/, '').trim()
  if (locale.startsWith('zh')) {
    return `${sentence}。Keepcape。`
  }
  return `${sentence}. Keepcape.`
}

export const rewriteShareText = async (apiClient: IApiClient, locale: string) => {
  const result = asApiResult<string>(
    await apiClient.post('/reader/share/draft', { product: SHARE_PRODUCT, language: locale }, true),
  )
  const text = typeof result?.data === 'string' ? result.data.trim() : ''
  if (!result?.success || !text) {
    throw new Error(result?.description || result?.message || 'empty share rewrite')
  }
  return ensureBrandName(stripShareUrls(text), locale)
}
