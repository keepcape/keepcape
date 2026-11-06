import { Language } from '@foxycape/core/kernal'
import { onBeforeUnmount, ref } from 'vue'
import { getHostContext } from '@/hostContext'
import { getLlm } from '@/ai/llm'
import { getTranslator } from './createTranslator'
import {
  AiPlatformName,
  EdgeMTPlatformName,
  TranslateOptions,
  isTranslateAbortError,
  type TranslateQuality,
} from './ITranslator'
import {
  loadSelectionTranslatePrefs,
  loadTranslateLanguages,
  executeSelectionTranslate,
  saveSelectionTranslatePrefs,
  type SelectionTranslateDeps,
} from './selectionTranslate'

export const createSelectionTranslateHostDeps = (): SelectionTranslateDeps => {
  const { storage, locale } = getHostContext()
  return {
    kv: storage.kv,
    getTranslator,
    getUiLanguage: () => locale.getCurrentLanguage() || 'en',
    getInuseModel: async () => {
      const llm = await getLlm()
      return llm.modelProvider.getInuseModel()
    },
  }
}

export const useSelectionTranslate = (
  deps: SelectionTranslateDeps,
  options?: {
    loadHistory?: (input: {
      engine: string
      targetLanguage: string
    }) => Promise<string | undefined>
    persistHistory?: (input: {
      engine: string
      targetLanguage: string
      translatedText: string
    }) => Promise<void>
  },
) => {
  const type = ref(EdgeMTPlatformName)
  const targetLanguage = ref('')
  const quality = ref<TranslateQuality>('low')
  const languages = ref<Language[]>([])
  const translatedText = ref('')
  const isLoading = ref(false)
  const errorMessage = ref('')
  const inuseModel = ref<{ platformId: string; model: string } | null>(null)
  const isReady = ref(false)

  let abortController: AbortController | null = null
  let requestSerial = 0

  const persist = async () => {
    await saveSelectionTranslatePrefs(deps, {
      type: type.value,
      targetLanguage: targetLanguage.value,
      quality: quality.value,
    })
  }

  const refreshInuseModel = async () => {
    if (type.value !== AiPlatformName) {
      inuseModel.value = null
      return
    }
    try {
      inuseModel.value = await deps.getInuseModel()
    } catch {
      inuseModel.value = null
    }
  }

  const initialize = async () => {
    const [prefs, langs] = await Promise.all([
      loadSelectionTranslatePrefs(deps),
      loadTranslateLanguages(deps),
    ])
    type.value = prefs.type
    targetLanguage.value = prefs.targetLanguage
    quality.value = prefs.quality ?? 'medium'
    languages.value = langs
    await refreshInuseModel()
    isReady.value = true
  }

  const abort = () => {
    abortController?.abort()
    abortController = null
  }

  const translate = async (
    sourceText: string,
    translationHint?: string,
    nextQuality?: TranslateQuality,
    skipHistory = false,
  ) => {
    abort()
    const serial = ++requestSerial
    errorMessage.value = ''
    isLoading.value = false
    if (!skipHistory) {
      try {
        const stored = await options?.loadHistory?.({
          engine: type.value,
          targetLanguage: targetLanguage.value,
        })
        if (serial !== requestSerial) {
          return
        }
        if (stored) {
          translatedText.value = stored
          return
        }
      } catch {
        /* fall through to a live translation */
      }
    }

    const controller = new AbortController()
    abortController = controller
    isLoading.value = true
    try {
      const translateOptions = new TranslateOptions()
      const hint = translationHint?.trim()
      if (hint) {
        translateOptions.translationHint = hint
      }
      translateOptions.quality = nextQuality ?? quality.value
      const result = await executeSelectionTranslate(
        {
          sourceText,
          type: type.value,
          targetLanguage: targetLanguage.value,
          abortController: controller,
          options: translateOptions,
          // onProgress: (_progress, item) => {
          //   if (serial !== requestSerial) {
          //     return
          //   }
          //   if (item?.translatedContent) {
          //     translatedText.value = item.translatedContent
          //   }
          // },
        },
        deps,
      )
      if (serial !== requestSerial) {
        return
      }
      translatedText.value = result.translatedText
      if (result.platformId && result.model) {
        inuseModel.value = { platformId: result.platformId, model: result.model }
      }
      try {
        await options?.persistHistory?.({
          engine: type.value,
          targetLanguage: targetLanguage.value,
          translatedText: result.translatedText,
        })
      } catch {
        /* history write must not break translation */
      }
    } catch (error) {
      if (serial !== requestSerial || isTranslateAbortError(error)) {
        return
      }
      errorMessage.value = error instanceof Error ? error.message : String(error)
    } finally {
      if (serial === requestSerial) {
        isLoading.value = false
        if (abortController === controller) {
          abortController = null
        }
      }
    }
  }

  const setEngine = async (
    nextType: string,
    sourceText: string,
    translationHint?: string,
    nextQuality?: TranslateQuality,
  ) => {
    if (type.value === nextType) {
      return
    }
    type.value = nextType
    translatedText.value = ''
    await persist()
    await refreshInuseModel()
    await translate(sourceText, translationHint, nextQuality)
  }

  const setTargetLanguage = async (
    code: string,
    sourceText: string,
    translationHint?: string,
    nextQuality?: TranslateQuality,
  ) => {
    if (!code || code === targetLanguage.value) {
      return
    }
    targetLanguage.value = code
    translatedText.value = ''
    await persist()
    await translate(sourceText, translationHint, nextQuality)
  }

  const setQuality = async (nextQuality: TranslateQuality) => {
    if (quality.value === nextQuality) {
      return
    }
    quality.value = nextQuality
    await persist()
  }

  onBeforeUnmount(() => {
    abort()
  })

  return {
    type,
    targetLanguage,
    quality,
    languages,
    translatedText,
    isLoading,
    errorMessage,
    inuseModel,
    isReady,
    initialize,
    translate,
    setEngine,
    setTargetLanguage,
    setQuality,
    abort,
  }
}
