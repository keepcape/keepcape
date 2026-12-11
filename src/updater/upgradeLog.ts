import { asApiResult } from '@/api'
import { isRecord } from '@/lib/is'
import { ResponseCode } from '@/api/ApiConstants'
import type { IApiClient } from '@/api/IApiClient'
import { EdgeMTPlatformName, useTranslator, type AiTranslatorContextDeps } from '@/services/translator'

export const UPGRADE_POPUP_DELAY_MS = 1000
export const UPGRADE_LIST_COUNT = 10

const URL_PATTERN = /https?:\/\/[^\s<>"'）】)\]]+/gi
const URL_PLACEHOLDER = (index: number) => `\uE000${index}\uE001`
const URL_PLACEHOLDER_PATTERN = /\uE000(\d+)\uE001/g

export type UpgradeLog = {
  version: string
  contents: string
  createTime?: string
}

export type UpgradeTranslateState = 'yes' | 'no' | ''

export type ParsedUpgradeLogs = {
  logs: UpgradeLog[]
  translateState: UpgradeTranslateState
}

export type UpgradeLogPart =
  | { type: 'text'; text: string }
  | { type: 'link'; href: string; text: string }

export type FetchUpgradeLogsInput = {
  mode: 'unread' | 'latest'
  displayLanguage: string
  version: string
  minVersion?: string
}

export type TranslateUpgradeLogsDeps = {
  translate?: (to: string, texts: string[]) => Promise<string[]>
  translator?: AiTranslatorContextDeps
}

const translationCache = new Map<string, string>()

export const resetUpgradeLogTranslationCache = () => {
  translationCache.clear()
}

export const toVersionNumber = (version: string | undefined) => {
  const raw = version?.replace(/[.]/g, '') ?? ''
  const parsed = Number.parseInt(raw, 10)
  return Number.isFinite(parsed) ? parsed : 0
}

export const newestUpgradeVersion = (logs: UpgradeLog[]) =>
  logs.reduce(
    (best, log) => (toVersionNumber(log.version) > toVersionNumber(best) ? log.version : best),
    '',
  )

export const logsNewerThan = (logs: UpgradeLog[], version: string) =>
  logs.filter((log) => toVersionNumber(log.version) > toVersionNumber(version))

export const hasUnconfirmedUpgrade = (currentVersion: string, confirmedVersion: string) => {
  if (!currentVersion.trim()) {
    return false
  }
  if (!confirmedVersion.trim()) {
    return true
  }
  return toVersionNumber(confirmedVersion) < toVersionNumber(currentVersion)
}

export const canShowUpgradePopup = (input: { view: string; isBlocked: boolean }) =>
  input.view === 'home' && !input.isBlocked

export const isChineseUiLanguage = (language: string) => {
  const code = language.trim().toLowerCase().replaceAll('_', '-')
  return code === 'zh' || code.startsWith('zh-')
}

export const protectUpgradeUrls = (text: string) => {
  const urls: string[] = []
  const next = text.replace(URL_PATTERN, (url) => {
    urls.push(url)
    return URL_PLACEHOLDER(urls.length - 1)
  })
  return { text: next, urls }
}

export const restoreUpgradeUrls = (text: string, urls: string[]) =>
  text.replace(URL_PLACEHOLDER_PATTERN, (_, index) => urls[Number(index)] ?? '')

export const splitUpgradeLines = (contents: string) =>
  contents.split(/\r\n|\r|\n/).map((line) => line.trim()).filter(Boolean)

export const linkifyUpgradeLine = (line: string): UpgradeLogPart[] => {
  const parts: UpgradeLogPart[] = []
  const matcher = new RegExp(URL_PATTERN.source, 'gi')
  let lastIndex = 0
  let match = matcher.exec(line)
  while (match) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', text: line.slice(lastIndex, match.index) })
    }
    parts.push({ type: 'link', href: match[0], text: match[0] })
    lastIndex = match.index + match[0].length
    match = matcher.exec(line)
  }
  if (lastIndex < line.length) {
    parts.push({ type: 'text', text: line.slice(lastIndex) })
  }
  return parts.length > 0 ? parts : [{ type: 'text', text: line }]
}

export const limitUnreadLogs = (logs: UpgradeLog[], confirmedVersion: string) => {
  if (!confirmedVersion.trim()) {
    return logs.slice(0, 1)
  }
  return logs
}

const readText = (value: unknown) => (typeof value === 'string' ? value : '')

export const parseUpgradeLogs = (data: unknown, fallbackVersion: string): UpgradeLog[] => {
  if (Array.isArray(data)) {
    return data.flatMap((item) => parseUpgradeLogs(item, fallbackVersion))
  }
  if (!isRecord(data)) {
    return []
  }
  const version = readText(data.version).trim() || fallbackVersion
  const contents = readText(data.contents) || readText(data.content)
  const createTime = readText(data.createTime) || readText(data.createDate)
  if (!version && !contents) {
    return []
  }
  return [
    {
      version,
      contents,
      ...(createTime ? { createTime } : {}),
    },
  ]
}

const readTranslateState = (value: unknown): UpgradeTranslateState => {
  const state = readText(value).trim().toLowerCase()
  return state === 'yes' || state === 'no' ? state : ''
}

export const parseUpgradeLogPayload = (data: unknown, fallbackVersion: string): ParsedUpgradeLogs => {
  if (isRecord(data) && Array.isArray(data.upgrades)) {
    return {
      logs: parseUpgradeLogs(data.upgrades, fallbackVersion),
      translateState: readTranslateState(data.translateState),
    }
  }
  return {
    logs: parseUpgradeLogs(data, fallbackVersion),
    translateState: '',
  }
}

export const shouldMachineTranslateUpgradeLogs = (translateState: string) =>
  translateState.trim().toLowerCase() !== 'yes'

export const fetchUpgradeLogs = async (
  apiClient: IApiClient,
  input: FetchUpgradeLogsInput,
): Promise<ParsedUpgradeLogs> => {
  const displayLanguage = input.displayLanguage.trim() || 'en'
  const parameters: Record<string, unknown> = {
    version: input.version,
    displayLanguage,
    minVersion: input.mode === 'latest' ? '1.0.0' : (input.minVersion ?? ''),
    showTranslateState: true,
  }
  if (input.mode === 'latest') {
    parameters.count = UPGRADE_LIST_COUNT
  }
  const result = asApiResult(await apiClient.post('/reader/upgrade/log', parameters))
  if (!result) {
    throw new Error('upgrade log request failed')
  }
  if (!result.success) {
    if (result.code === ResponseCode.NoRecord) {
      return { logs: [], translateState: '' }
    }
    throw new Error(result.description || result.message || 'upgrade log request failed')
  }
  return parseUpgradeLogPayload(result.data, input.version)
}

const translationCacheKey = (version: string, language: string) => `${version}\0${language}`

const defaultTranslate = async (
  deps: AiTranslatorContextDeps,
  to: string,
  texts: string[],
) => {
  const translator = await useTranslator(deps, EdgeMTPlatformName)
  const result = await translator.translate(to, texts, { reserveBlankLine: true })
  if (result.outputs?.length !== texts.length) {
    return texts
  }
  return result.outputs.map((item, index) => item.translatedContent || texts[index] || '')
}

export const translateUpgradeLogs = async (
  logs: UpgradeLog[],
  language: string,
  deps?: TranslateUpgradeLogsDeps,
): Promise<UpgradeLog[]> => {
  if (logs.length === 0 || isChineseUiLanguage(language)) {
    return logs
  }
  const pending: { index: number; text: string; urls: string[] }[] = []
  const next = logs.map((log, index) => {
    const cached = translationCache.get(translationCacheKey(log.version, language))
    if (cached != null) {
      return { ...log, contents: cached }
    }
    const protectedText = protectUpgradeUrls(log.contents)
    pending.push({ index, text: protectedText.text, urls: protectedText.urls })
    return { ...log }
  })
  if (pending.length === 0) {
    return next
  }
  try {
    const translate =
      deps?.translate ??
      ((to: string, texts: string[]) => {
        if (!deps?.translator) {
          return Promise.resolve(texts)
        }
        return defaultTranslate(deps.translator, to, texts)
      })
    const translated = await translate(
      language,
      pending.map((item) => item.text),
    )
    if (translated.length !== pending.length) {
      return logs
    }
    for (let i = 0; i < pending.length; i += 1) {
      const item = pending[i]
      const restored = restoreUpgradeUrls(translated[i] ?? item.text, item.urls)
      next[item.index] = { ...next[item.index], contents: restored }
      translationCache.set(translationCacheKey(next[item.index].version, language), restored)
    }
    return next
  } catch {
    return logs
  }
}
