import { Language } from '@foxycape/core/kernal'
import { DefaultOfficialPlatformId } from '@/ai/llm/model/ILlmModelProvider'
import { getHostContext, hasHostContext } from '@/hostContext'
import { getEdgeTranslator } from '@/services/translator/createTranslator'
import type { IKVStorage } from '@/storage/IKVStorage'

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

export const loadAiReplyLanguages = async (): Promise<Language[]> => {
  const { locale } = getHostContext()
  const uiLanguage = locale.getCurrentLanguage() || 'en'
  try {
    const languages = await getEdgeTranslator().getLanguages(uiLanguage)
    if (languages.length > 0) {
      return languages
    }
  } catch {
    // fall through to UI languages
  }
  return locale.getSupportedLanguages()
}

export const loadAiReplyLanguage = async (): Promise<AiReplyLanguage> => {
  const { storage, locale } = getHostContext()
  const uiLanguage = locale.getCurrentLanguage() || 'en'
  const prefs = await loadAiChatPrefs(storage.kv, uiLanguage)
  try {
    const languages = await loadAiReplyLanguages()
    const language = await getEdgeTranslator().getLanguage(prefs.responseLanguage || uiLanguage, languages)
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

export const saveAiReplyLanguage = async (code: string): Promise<AiReplyLanguage> => {
  const { storage } = getHostContext()
  await saveAiChatPrefs(storage.kv, { responseLanguage: code })
  return loadAiReplyLanguage()
}

export const resolveInuseModelLabel = async (): Promise<string> => {
  const { getLlm } = await import('@/ai/llm')
  const llm = await getLlm()
  const inuse = await llm.modelProvider.getInuseModel()
  const settings = await llm.modelProvider.getSettings()
  const platform = settings.find((item) => item.id === inuse.platformId)
  const model = platform?.models?.find((item) => item.name === inuse.model)
  const isOfficial =
    platform?.isOfficial
    || platform?.id === DefaultOfficialPlatformId
    || inuse.platformId === DefaultOfficialPlatformId
  if (isOfficial) {
    if (hasHostContext()) {
      return getHostContext().locale.getText('reader.officialModel', 'Official model')
    }
    return 'Official model'
  }
  return model?.title || inuse.model || ''
}
