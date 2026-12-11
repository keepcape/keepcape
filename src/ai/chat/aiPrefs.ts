import type { IEventEmitter, ILocale, Language } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { LlmModelProviderDeps } from '@/ai/llm'
import { useEdgeTranslator } from '@/services/translator/useEdgeTranslator'
import type { IKVStorage } from '@/storage/IKVStorage'
import type { IStorage } from '@/storage/IStorage'

export type AiReplyLanguageDeps = {
  httpClient: IHttpClient
  storage: IStorage
  locale: ILocale
}

export const AI_PREFS_TABLE = 'ai-prefs'
export const AI_PREFS_KEY = 'chat'

export type AiChatPrefs = {
  responseLanguage: string
}

export type AiReplyLanguage = {
  code: string
  title: string
}

const asPrefs = (value: AiChatPrefs): AiChatPrefs | undefined => {
  if (!value || typeof value !== 'object') {
    return undefined
  }
  const language =value.responseLanguage
  if (typeof language !== 'string' || !language.trim()) {
    return undefined
  }
  return { responseLanguage: language.trim() }
}

export const loadAiChatPrefs = async (
  kv: IKVStorage,
  fallbackLanguage: string,
): Promise<AiChatPrefs> => {
  const stored = asPrefs(await kv.get<AiChatPrefs>(AI_PREFS_TABLE, AI_PREFS_KEY))
  return {
    responseLanguage: stored?.responseLanguage || fallbackLanguage,
  }
}

export const saveAiChatPrefs = async (kv: IKVStorage, prefs: AiChatPrefs): Promise<void> => {
  await kv.set(AI_PREFS_TABLE, AI_PREFS_KEY, {
    responseLanguage: prefs.responseLanguage.trim(),
  })
}

export const loadAiReplyLanguages = async (deps: AiReplyLanguageDeps): Promise<Language[]> => {
  const uiLanguage = deps.locale.getCurrentLanguage() || 'en'
  try {
    const languages = await useEdgeTranslator({
      httpClient: deps.httpClient,
      storage: deps.storage,
    }).getLanguages(uiLanguage)
    if (languages.length > 0) {
      return languages
    }
  } catch {
    // fall through to UI languages
  }
  return deps.locale.getSupportedLanguages()
}

export const loadAiReplyLanguage = async (deps: AiReplyLanguageDeps): Promise<AiReplyLanguage> => {
  const uiLanguage = deps.locale.getCurrentLanguage() || 'en'
  const prefs = await loadAiChatPrefs(deps.storage.kv, uiLanguage)
  try {
    const languages = await loadAiReplyLanguages(deps)
    const language = await useEdgeTranslator({
      httpClient: deps.httpClient,
      storage: deps.storage,
    }).getLanguage(prefs.responseLanguage || uiLanguage, languages)
    return {
      code: language.code || prefs.responseLanguage || uiLanguage,
      title: language.title || language.code || prefs.responseLanguage || uiLanguage,
    }
  } catch {
    return {
      code: prefs.responseLanguage || uiLanguage,
      title: prefs.responseLanguage || uiLanguage,
    }
  }
}

export const saveAiReplyLanguage = async (
  code: string,
  deps: AiReplyLanguageDeps,
): Promise<AiReplyLanguage> => {
  await saveAiChatPrefs(deps.storage.kv, { responseLanguage: code })
  return loadAiReplyLanguage(deps)
}

export const resolveInuseModelLabel = async (
  deps: LlmModelProviderDeps,
  events: Pick<IEventEmitter, 'emit'>,
): Promise<string> => {
  const { useModelProvider } = await import('@/ai/llm')
  const inuse = await useModelProvider(deps, events).getInuseModel()
  return inuse.modelLabel
}
