<script setup lang="ts">
import { IFontProvider, type Font, type FontSource, type Reader } from '@foxycape/core/kernal'
import { Check, ChevronLeft, ChevronRight, ListFilter, LoaderCircle, Plus, Search, Trash2 } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { findReaderRoot, useDismissOnOutside, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useNotifier } from '@/notifier/useNotifier.ts'
import {
  GOOGLE_FONT_SCRIPT_OPTIONS,
  listGoogleFontsBySubsets,
  loadSelectedGoogleFontSubsets,
  localeToGoogleSubset,
  normalizeGoogleFontSubsets,
  saveSelectedGoogleFontSubsets,
} from '@/services/font/googleFonts'
import { resolveElementTextDirection } from '@/reader-api/textDirection'
import SettingGroup from './SettingGroup.vue'
import FontSizeControl from './FontSizeControl.vue'
import type { FontPreviewState, IFontPreview } from '@/services/font/IFontPreview'
import {
  FONT_PREVIEW_DEFAULT,
  FONT_PREVIEW_MAX_LENGTH,
  FontPreview,
  clampFontPreviewText,
} from '@/services/font/FontPreview'

type PickerPage = 'sources' | 'list'

const props = defineProps<{
  reader?: Reader
  fontProvider?: IFontProvider
  showFontSize?: boolean
  fontSize?: number
  defaultFontSize?: number
  pickOnly?: boolean
  selectedName?: string
  changeLocalFonts?: (enabled: boolean) => void
}>()

const emit = defineEmits<{
  close: []
  changed: []
  pick: [font: Font]
  'update:fontSize': [value: number]
}>()

const { t, language } = useLocale()

const page = ref<PickerPage>('sources')
const activeSource = ref<FontSource>('default')
const search = ref('')
const registeredFonts = ref<Font[]>([])
const googleFonts = ref<Font[]>([])
const currentName = ref('default')
const hasLoadedLocalFonts = ref(false)
const isLoadingGoogle = ref(false)
const isLoadingLocal = ref(false)
const isImporting = ref(false)
const isChanging = ref(false)
const changingName = ref('')
const fileInputEl = ref<HTMLInputElement | null>(null)
const selectedSubsets = ref<string[]>([])
const loadedSubsetsKey = ref('')
let selectedSubsetsReady = false
let restoringSubsets: Promise<void> | undefined
const isScriptMenuOpen = ref(false)
const scriptTriggerEl = ref<HTMLElement | null>(null)
const scriptMenuEl = ref<HTMLElement | null>(null)
const scriptMenuStyle = ref<Record<string, string>>({})
const isScriptMaskHolding = ref(false)
const isScriptMaskShown = computed(() => isScriptMenuOpen.value || isScriptMaskHolding.value)
let scriptMaskReleaseTimer = 0
const readerRootEl = computed(() => findReaderRoot(scriptTriggerEl.value))
const scriptTriggerDir = computed(() => resolveElementTextDirection(scriptTriggerEl.value))
let googleLoadSeq = 0

const catalog = computed(() => (hasHostContext() ? getHostContext().fontLoader : undefined))

const notifySuccess = (message: string) => {
  if (props.reader) {
    props.reader.notifier.success(message)
    return
  }
  useNotifier().success(message)
}

const notifyError = (message: string) => {
  if (props.reader) {
    props.reader.notifier.error(message)
    return
  }
  useNotifier().error(message)
}

const defaultSubset = computed(() => {
  const language = props.reader?.locale.getCurrentLanguage()
    ?? (hasHostContext() ? getHostContext().locale.getCurrentLanguage() : '')
  return localeToGoogleSubset(language)
})

const resolvedSubsets = computed(() => normalizeGoogleFontSubsets(selectedSubsets.value, defaultSubset.value))

const hasCustomScriptFilter = computed(() => {
  return resolvedSubsets.value.length !== 1 || resolvedSubsets.value[0] !== defaultSubset.value
})

useHistoryLayer(
  () => page.value === 'list',
  () => {
    page.value = 'sources'
  },
)

useHistoryLayer(isScriptMenuOpen, () => {
  isScriptMenuOpen.value = false
})

useDismissOnOutside({
  isOpen: isScriptMenuOpen,
  getRoots: () => [scriptTriggerEl.value, scriptMenuEl.value],
  onDismiss: () => {
    isScriptMenuOpen.value = false
  },
})

const sourceTitle = computed(() => {
  if (activeSource.value === 'system') {
    return t('reader.loadLocalFonts', 'Local fonts')
  }
  if (activeSource.value === 'google') {
    return t('reader.googleFonts', 'Google fonts')
  }
  if (activeSource.value === 'imported') {
    return t('reader.importedFonts', 'Imported fonts')
  }
  return t('reader.resetToDefault', 'Default')
})

const defaultFonts = computed(() => registeredFonts.value.filter((font) => font.source === 'default' || font.isDefault))
const systemFonts = computed(() => registeredFonts.value.filter((font) => font.source === 'system' || font.isSystemFont))
const importedFonts = computed(() => registeredFonts.value.filter((font) => font.source === 'imported'))

const listFonts = computed(() => {
  if (activeSource.value === 'google') {
    return googleFonts.value
  }
  if (activeSource.value === 'system') {
    return systemFonts.value
  }
  if (activeSource.value === 'imported') {
    return importedFonts.value
  }
  return defaultFonts.value
})

const filteredFonts = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) {
    return listFonts.value
  }
  return listFonts.value.filter((font) => {
    return font.title.toLowerCase().includes(keyword) || font.family.toLowerCase().includes(keyword)
  })
})

const emptyFontsLabel = computed(() => {
  if (search.value.trim()) {
    return t('reader.fontsNoMatch', 'No matching fonts')
  }
  if (activeSource.value === 'imported') {
    return t('reader.importedFontsEmpty', 'No imported fonts')
  }
  return t('reader.fontsEmpty', 'No fonts')
})

const localStatus = computed(() => {
  if (!catalog.value?.supportLocalFonts) {
    return t('reader.localFontsUnsupported', 'Not supported')
  }
  if (!hasLoadedLocalFonts.value) {
    return t('reader.localFontsNotLoaded', 'Not loaded')
  }
  return String(systemFonts.value.length)
})

const googleStatus = computed(() => {
  if (isLoadingGoogle.value && googleFonts.value.length === 0) {
    return ''
  }
  return String(googleFonts.value.length)
})

const sourceCountLabel = computed(() => {
  if (page.value !== 'list') {
    return ''
  }
  if (activeSource.value === 'google') {
    return googleStatus.value
  }
  if (activeSource.value === 'system' && !hasLoadedLocalFonts.value) {
    return ''
  }
  return String(listFonts.value.length)
})

const canImportFonts = computed(() => {
  if (!hasHostContext()) {
    return false
  }
  return getHostContext().fileVisitor.supportFileSystem()
})

const isUsingDefaultFont = computed(() => currentName.value === 'default')

const refreshRegistered = async () => {
  const loader = catalog.value
  if (!loader) {
    registeredFonts.value = []
    hasLoadedLocalFonts.value = false
    return
  }
  registeredFonts.value = await loader.getFonts()
  hasLoadedLocalFonts.value = loader.hasLoadedLocalFonts
  if (props.pickOnly) {
    if (props.selectedName) {
      currentName.value = props.selectedName
    }
    return
  }
  const current = await props.fontProvider?.getCurrentFont()
  if (current) {
    currentName.value = current.name
  }
}

watch(
  () => props.selectedName,
  (name) => {
    if (props.pickOnly && name) {
      currentName.value = name
    }
  },
)

const openSource = async (source: FontSource) => {
  activeSource.value = source
  search.value = ''
  page.value = 'list'
  if (source === 'google') {
    await loadGoogleFonts()
  }
}

const subsetStorage = () => (hasHostContext() ? getHostContext().storage.kv : undefined)

const ensureSelectedSubsets = async () => {
  if (selectedSubsetsReady) {
    return
  }
  if (!restoringSubsets) {
    restoringSubsets = (async () => {
      try {
        const storage = subsetStorage()
        const stored = storage ? await loadSelectedGoogleFontSubsets(storage) : []
        selectedSubsets.value = stored.length > 0 ? stored : [defaultSubset.value]
      } catch {
        selectedSubsets.value = [defaultSubset.value]
      } finally {
        selectedSubsetsReady = true
      }
    })()
  }
  await restoringSubsets
}

const persistSelectedSubsets = (subsets: string[]) => {
  const storage = subsetStorage()
  if (!storage) {
    return
  }
  void saveSelectedGoogleFontSubsets(storage, subsets, defaultSubset.value)
}

const loadGoogleFonts = async (force = false) => {
  await ensureSelectedSubsets()
  if (selectedSubsets.value.length === 0) {
    selectedSubsets.value = [defaultSubset.value]
  }
  const subsets = normalizeGoogleFontSubsets(selectedSubsets.value, defaultSubset.value)
  const key = subsets.join(',')
  if (!force && googleFonts.value.length > 0 && loadedSubsetsKey.value === key) {
    return
  }
  const httpClient = props.reader
    ? await props.reader.services.get('httpClient', true)
    : hasHostContext()
      ? getHostContext().httpClient
      : undefined
  if (!httpClient) {
    googleFonts.value = []
    loadedSubsetsKey.value = ''
    return
  }
  const seq = ++googleLoadSeq
  isLoadingGoogle.value = true
  try {
    const fonts = await listGoogleFontsBySubsets(httpClient, subsets, {
      storage: subsetStorage(),
      proxyEndPoint: hasHostContext() ? getHostContext().apiClient.apiSettings.endPoint : undefined,
      apiKey: hasHostContext() ? getHostContext().appConfig.fonts?.google?.apiKey : undefined,
    })
    if (seq !== googleLoadSeq) {
      return
    }
    googleFonts.value = fonts
    loadedSubsetsKey.value = key
  } catch (error) {
    if (seq !== googleLoadSeq) {
      return
    }
    googleFonts.value = []
    loadedSubsetsKey.value = ''
    const message = error instanceof Error ? error.message : String(error)
    notifyError(
      t('reader.googleFontsFailed', 'Failed to load Google fonts: {message}', {
        message,
      }),
    )
  } finally {
    if (seq === googleLoadSeq) {
      isLoadingGoogle.value = false
    }
  }
}

const positionScriptMenu = () => {
  const trigger = scriptTriggerEl.value
  const root = readerRootEl.value
  const rect = trigger?.getBoundingClientRect()
  if (!trigger || !root || !rect) {
    return
  }
  const rootRect = root.getBoundingClientRect()
  const isRtl = resolveElementTextDirection(trigger) === 'rtl'
  const inlineEnd = isRtl ? rect.left - rootRect.left : rootRect.right - rect.right
  scriptMenuStyle.value = {
    position: 'absolute',
    top: `${rect.bottom + 4 - rootRect.top + root.scrollTop}px`,
    insetInlineEnd: `${Math.max(0, inlineEnd)}px`,
    zIndex: '80',
  }
}

const toggleScriptMenu = async () => {
  isScriptMenuOpen.value = !isScriptMenuOpen.value
  if (isScriptMenuOpen.value) {
    await nextTick()
    positionScriptMenu()
  }
}

const releaseScriptMask = () => {
  window.clearTimeout(scriptMaskReleaseTimer)
  scriptMaskReleaseTimer = window.setTimeout(() => {
    scriptMaskReleaseTimer = 0
    isScriptMaskHolding.value = false
  }, 0)
}

const onScriptMaskPointerDown = (event: PointerEvent) => {
  event.preventDefault()
  event.stopPropagation()
  isScriptMaskHolding.value = true
  isScriptMenuOpen.value = false
}

const onScriptMaskPointerUp = (event: PointerEvent) => {
  event.preventDefault()
  event.stopPropagation()
  releaseScriptMask()
}

const onScriptMaskClick = (event: MouseEvent) => {
  event.preventDefault()
  event.stopPropagation()
}

const isSubsetSelected = (id: string) => resolvedSubsets.value.includes(id)

const toggleSubset = (id: string) => {
  void (async () => {
    await ensureSelectedSubsets()
    const current = resolvedSubsets.value
    if (current.includes(id)) {
      selectedSubsets.value = current.length === 1 ? [defaultSubset.value] : current.filter((item) => item !== id)
    } else {
      selectedSubsets.value = [...current, id]
    }
    persistSelectedSubsets(selectedSubsets.value)
    await loadGoogleFonts(true)
  })()
}

const setLocalFontsEnabled = (enabled: boolean) => {
  props.changeLocalFonts?.(enabled)
}

const loadLocalFonts = async () => {
  if (isLoadingLocal.value) {
    return
  }
  isLoadingLocal.value = true
  try {
    const loader = catalog.value
    if (!loader) {
      return
    }
    const success = await loader.loadLocalFonts(true)
    if (!success) {
      return
    }
    setLocalFontsEnabled(true)
    notifySuccess(t('reader.localFontsLoaded', 'Local fonts loaded'))
    await refreshRegistered()
    emit('changed')
  } finally {
    isLoadingLocal.value = false
  }
}

const unloadLocalFonts = async () => {
  if (isLoadingLocal.value) {
    return
  }
  isLoadingLocal.value = true
  try {
    fontPreview?.invalidateFontPreviews()
    await catalog.value?.removeLocalFonts()
    setLocalFontsEnabled(false)
    notifySuccess(t('reader.localFontsUnloaded', 'Local fonts unloaded'))
    await refreshRegistered()
    emit('changed')
  } finally {
    isLoadingLocal.value = false
  }
}

const useDefaultFont = async () => {
  if (isChanging.value) {
    return
  }
  if (props.pickOnly) {
    const font = await catalog.value?.getFont('default')
    if (!font) {
      return
    }
    emit('pick', font)
    emit('close')
    return
  }
  if (!isUsingDefaultFont.value) {
    const font = await catalog.value?.getFont('default')
    if (font) {
      await selectFont(font)
    }
  }
  emit('close')
}

const selectFont = async (font: Font) => {
  if (isChanging.value) {
    return
  }
  if (props.pickOnly) {
    currentName.value = font.name
    emit('pick', font)
    return
  }
  isChanging.value = true
  changingName.value = font.name
  try {
    if (!props.fontProvider) {
      return
    }
    await props.fontProvider.changeFont(font)
    await refreshRegistered()
    emit('changed')
  } finally {
    isChanging.value = false
    changingName.value = ''
  }
}

const onImportFiles = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const files = input.files ? Array.from(input.files) : []
  input.value = ''
  if (files.length === 0 || isImporting.value) {
    return
  }
  isImporting.value = true
  try {
    const result = await catalog.value?.importFontFiles(files)
    await refreshRegistered()
    if (result && result.imported > 0) {
      notifySuccess(
        t('reader.importedFontsLoaded', 'Imported {count} fonts', { count: result.imported }),
      )
      emit('changed')
    }
  } finally {
    isImporting.value = false
  }
}

const removeImported = async (font: Font, event: Event) => {
  event.stopPropagation()
  await catalog.value?.deleteImportedFont(font.name)
  await refreshRegistered()
  emit('changed')
}

const goBack = () => {
  isScriptMenuOpen.value = false
  if (page.value === 'list') {
    page.value = 'sources'
    search.value = ''
    return
  }
  emit('close')
}

const onCatalogChange = () => {
  void refreshRegistered()
}

const fontListEl = ref<HTMLElement | null>(null)
const localizedPreviewText = () => t('reader.fontPreviewPlaceholder', FONT_PREVIEW_DEFAULT)
const previewDraft = ref(localizedPreviewText())
let previewCustom = false
let previewDirty = false
let previewCommitTimer: ReturnType<typeof setTimeout> | undefined
let previewObserver: IntersectionObserver | undefined

const previewState = reactive<FontPreviewState>({
  text: FONT_PREVIEW_DEFAULT,
  families: {},
  pending: {},
})
const fontPreview: IFontPreview | undefined = hasHostContext()
  ? new FontPreview({
      activator: getHostContext().fontActivator,
      fileVisitor: getHostContext().fileVisitor,
      fontLoader: getHostContext().fontLoader,
      storage: getHostContext().storage.kv,
      state: previewState,
    })
  : undefined

const previewFamily = (name: string) => fontPreview?.state.families[name]

const isPreviewPending = (name: string) => fontPreview?.state.pending[name] === true

const showLocalePreview = () => {
  const text = localizedPreviewText()
  previewDraft.value = text
  fontPreview?.applyLocaleFontPreviewText(text)
}

showLocalePreview()

const schedulePreviewCommit = () => {
  if (previewCommitTimer) {
    clearTimeout(previewCommitTimer)
  }
  previewCommitTimer = setTimeout(() => {
    previewCommitTimer = undefined
    void fontPreview?.changeFontPreviewText(previewDraft.value)
  }, 400)
}

const onPreviewInput = (event: Event) => {
  const input = event.target as HTMLInputElement
  const next = clampFontPreviewText(input.value)
  if (input.value !== next) {
    input.value = next
  }
  previewDraft.value = next
  previewDirty = true
  if (!next.trim()) {
    if (previewCommitTimer) {
      clearTimeout(previewCommitTimer)
      previewCommitTimer = undefined
    }
    return
  }
  previewCustom = true
  schedulePreviewCommit()
}

const onPreviewBlur = () => {
  if (previewCommitTimer) {
    clearTimeout(previewCommitTimer)
    previewCommitTimer = undefined
  }
  if (!previewDraft.value.trim()) {
    previewDirty = false
    previewCustom = false
    showLocalePreview()
    void fontPreview?.clearStoredFontPreviewText()
    return
  }
  if (!previewDirty) {
    return
  }
  previewCustom = true
  const next = previewDraft.value.trim()
  previewDraft.value = next
  void fontPreview?.changeFontPreviewText(next)
}

const bindPreviewObserver = () => {
  previewObserver?.disconnect()
  const root = fontListEl.value
  if (!root || typeof IntersectionObserver === 'undefined') {
    return
  }
  previewObserver = new IntersectionObserver((entries) => {
    for (const entry of entries) {
      const name = (entry.target as HTMLElement).dataset.fontName
      if (!name) {
        continue
      }
      if (!entry.isIntersecting) {
        fontPreview?.hideFontPreview(name)
        continue
      }
      const font = filteredFonts.value.find((item) => item.name === name)
      if (font) {
        fontPreview?.showFontPreview(font)
      }
    }
  }, { root, rootMargin: '500px 0px' })
  for (const node of root.querySelectorAll<HTMLElement>('[data-font-name]')) {
    previewObserver.observe(node)
  }
}

watch(page, (value) => {
  if (value !== 'list') {
    fontPreview?.releaseFontPreviews()
    previewObserver?.disconnect()
  }
})

watch(filteredFonts, async () => {
  if (page.value !== 'list') {
    return
  }
  fontPreview?.syncFontPreview(filteredFonts.value)
  await nextTick()
  bindPreviewObserver()
})

watch(fontListEl, async (element) => {
  if (!element) {
    previewObserver?.disconnect()
    fontPreview?.releaseFontPreviews()
    return
  }
  await nextTick()
  bindPreviewObserver()
})

watch(language, () => {
  if (previewCustom || previewDirty) {
    return
  }
  showLocalePreview()
})

onMounted(() => {
  catalog.value?.addChangeListener(onCatalogChange)
  void refreshRegistered()
  void loadGoogleFonts()
  showLocalePreview()
  void fontPreview?.loadSavedFontPreviewText()?.then((text) => {
    if (previewDirty) {
      return
    }
    if (!text) {
      previewCustom = false
      showLocalePreview()
      return
    }
    previewCustom = true
    previewDraft.value = text
  })
})

onBeforeUnmount(() => {
  catalog.value?.removeChangeListener(onCatalogChange)
  if (previewCommitTimer) {
    clearTimeout(previewCommitTimer)
  }
  previewObserver?.disconnect()
  fontPreview?.releaseFontPreviews()
  window.clearTimeout(scriptMaskReleaseTimer)
})
</script>

<template>
  <div class="flex flex-col gap-3 pt-2">
    <div class="flex items-center gap-2 px-1">
      <button
        class="inline-flex size-8 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
        type="button"
        :aria-label="t('reader.back', 'Back')"
        @click="goBack"
      >
        <ChevronLeft class="size-4 rtl:-scale-x-100" />
      </button>
      <div class="flex min-w-0 flex-1 items-baseline gap-1.5">
        <span class="truncate text-sm font-medium">
          {{ page === 'sources' ? t('reader.fontFamily', 'Font family') : sourceTitle }}
        </span>
        <span
          v-if="sourceCountLabel"
          class="shrink-0 text-xs font-normal text-muted-foreground"
        >{{ sourceCountLabel }}</span>
      </div>
      <button
        v-if="page === 'sources'"
        class="ms-auto shrink-0 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground min-h-8"
        type="button"
        :disabled="isChanging"
        :title="t('reader.useDefaultFontHint', 'Uses fonts specified by the document first; falls back to system fonts if none are set.')"
        @click="useDefaultFont"
      >
        {{ t('reader.useDefaultFont', 'Use default') }}
      </button>
      <button
        v-if="page === 'list' && activeSource === 'system' && hasLoadedLocalFonts"
        class="ms-auto inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        type="button"
        :disabled="isLoadingLocal"
        @click="unloadLocalFonts"
      >
        {{ t('reader.unloadLocalFonts', 'Unload') }}
      </button>
      <button
        v-if="page === 'list' && activeSource === 'imported' && canImportFonts"
        class="ms-auto inline-flex items-center gap-1 rounded-md bg-muted px-2 py-1 text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        type="button"
        :disabled="isImporting"
        @click="fileInputEl?.click()"
      >
        <LoaderCircle
          v-if="isImporting"
          class="size-3.5 animate-spin"
        />
        <Plus
          v-else
          class="size-3.5"
        />
        {{ t('reader.importFonts', 'Import') }}
      </button>
    </div>

    <SettingGroup
      v-if="page === 'sources'"
      :title="t('reader.fontSources', 'Sources')"
    >
      <button
        v-if="catalog?.supportLocalFonts"
        class="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-start text-sm hover:bg-accent"
        type="button"
        @click="openSource('system')"
      >
        <span>{{ t('reader.loadLocalFonts', 'Local fonts') }}</span>
        <span class="inline-flex items-center gap-2 text-muted-foreground">
          <span>{{ localStatus }}</span>
          <ChevronRight class="size-3.5 opacity-70 rtl:-scale-x-100" />
        </span>
      </button>
      <button
        class="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-start text-sm hover:bg-accent"
        type="button"
        @click="openSource('google')"
      >
        <span>{{ t('reader.googleFonts', 'Google fonts') }}</span>
        <span class="inline-flex items-center gap-2 text-muted-foreground">
          <LoaderCircle
            v-if="isLoadingGoogle && googleFonts.length === 0"
            class="size-3.5 animate-spin"
          />
          <span v-else>{{ googleStatus }}</span>
          <ChevronRight class="size-3.5 opacity-70 rtl:-scale-x-100" />
        </span>
      </button>
      <button
        v-if="canImportFonts"
        class="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-start text-sm hover:bg-accent"
        type="button"
        @click="openSource('imported')"
      >
        <span>{{ t('reader.importedFonts', 'Imported fonts') }}</span>
        <span class="inline-flex items-center gap-2 text-muted-foreground">
          <span>{{ importedFonts.length }}</span>
          <ChevronRight class="size-3.5 opacity-70 rtl:-scale-x-100" />
        </span>
      </button>
    </SettingGroup>

    <template v-else>
      <div
        v-if="activeSource === 'system' && !hasLoadedLocalFonts"
        class="px-1"
      >
        <button
          class="inline-flex w-full items-center justify-center gap-2 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground hover:bg-accent hover:text-foreground"
          type="button"
          :disabled="isLoadingLocal"
          @click="loadLocalFonts"
        >
          <LoaderCircle
            v-if="isLoadingLocal"
            class="size-4 animate-spin"
          />
          {{ t('reader.loadLocalFontsAction', 'Load local fonts') }}
        </button>
      </div>
      <div
        v-else
        class="flex flex-col gap-2"
      >
        <div class="mx-1 flex items-center gap-2">
          <label class="relative min-w-0 flex-1">
            <Search class="pointer-events-none absolute start-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              v-model="search"
              class="w-full rounded-md border bg-background py-1.5 ps-7 pe-2 text-sm"
              type="search"
              :placeholder="t('reader.searchFonts', 'Filter fonts')"
            >
          </label>
          <button
            v-if="activeSource === 'google'"
            ref="scriptTriggerEl"
            class="inline-flex size-8 shrink-0 items-center justify-center rounded-md border bg-background text-muted-foreground hover:bg-accent hover:text-foreground"
            type="button"
            :aria-expanded="isScriptMenuOpen"
            :aria-pressed="hasCustomScriptFilter"
            :aria-label="t('reader.fontScripts', 'Scripts')"
            :title="t('reader.fontScripts', 'Scripts')"
            @click="toggleScriptMenu"
          >
            <ListFilter
              class="size-3.5"
              :class="hasCustomScriptFilter ? 'text-primary' : ''"
            />
          </button>
        </div>
        <label class="mx-1 block">
          <span class="mb-1 block text-xs text-muted-foreground">{{ t('reader.fontPreview', 'Preview') }}</span>
          <input
            class="w-full rounded-md border bg-background px-2 py-1.5 text-sm"
            type="text"
            :maxlength="FONT_PREVIEW_MAX_LENGTH"
            :value="previewDraft"
            :placeholder="t('reader.fontPreviewPlaceholder', FONT_PREVIEW_DEFAULT)"
            @input="onPreviewInput"
            @blur="onPreviewBlur"
          >
        </label>
        <div
          v-if="activeSource === 'google' && isLoadingGoogle && googleFonts.length === 0"
          class="flex min-h-64 items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground"
        >
          <LoaderCircle class="size-4 animate-spin" />
          {{ t('reader.googleFontsLoading', 'Loading Google fonts') }}
        </div>
        <div
          v-else-if="isImporting"
          class="flex items-center justify-center gap-2 px-3 py-6 text-sm text-muted-foreground"
        >
          <LoaderCircle class="size-4 animate-spin" />
          {{ t('reader.importedFontsImporting', 'Importing fonts') }}
        </div>
        <div
          v-else-if="filteredFonts.length === 0 && !isLoadingGoogle"
          class="px-3 py-6 text-center text-sm text-muted-foreground"
        >
          {{ emptyFontsLabel }}
        </div>
        <div
          v-else
          ref="fontListEl"
          class="relative max-h-80 overflow-y-auto rounded-xl bg-card"
          :class="THIN_SCROLLBAR_CLASS"
        >
          <div
            v-for="font in filteredFonts"
            :key="font.name"
            :data-font-name="font.name"
            class="flex items-center gap-1 hover:bg-accent"
            :class="currentName === font.name ? 'bg-accent' : ''"
          >
            <button
              class="flex min-w-0 flex-1 items-center justify-between gap-3 px-3 py-2 text-start text-sm"
              type="button"
              :disabled="isChanging"
              @click="selectFont(font)"
            >
              <span class="min-w-0 flex-1">
                <span class="block truncate">{{ font.title }}</span>
                <span
                  v-if="isPreviewPending(font.name)"
                  class="font-preview-shimmer mt-0.5 block h-6 truncate text-base leading-6"
                  aria-hidden="true"
                  aria-busy="true"
                >{{ fontPreview?.state.text }}</span>
                <span
                  v-else-if="previewFamily(font.name)"
                  class="mt-0.5 block h-6 truncate text-base leading-6"
                  aria-hidden="true"
                  :style="{ fontFamily: previewFamily(font.name) }"
                >{{ fontPreview?.state.text }}</span>
              </span>
              <span
                v-if="changingName === font.name"
                class="inline-flex size-3.5 shrink-0 text-muted-foreground [transform:translateZ(0)]"
              >
                <span class="inline-flex size-full animate-spin">
                  <LoaderCircle class="size-3.5" />
                </span>
              </span>
            </button>
            <button
              v-if="activeSource === 'imported'"
              class="me-2 rounded p-1 text-muted-foreground hover:text-foreground"
              type="button"
              :aria-label="t('reader.deleteImportedFont', 'Remove imported font')"
              @click="removeImported(font, $event)"
            >
              <Trash2 class="size-3.5" />
            </button>
          </div>
          <div
            v-if="activeSource === 'google' && isLoadingGoogle"
            class="absolute inset-0 z-10 flex items-center justify-center gap-2 rounded-xl bg-background/70 text-sm text-muted-foreground"
          >
            <LoaderCircle class="size-4 animate-spin" />
            {{ t('reader.googleFontsLoading', 'Loading Google fonts') }}
          </div>
        </div>
      </div>
    </template>

    <FontSizeControl
      v-if="showFontSize"
      :model-value="fontSize ?? 18"
      :default-value="defaultFontSize ?? 18"
      @update:model-value="emit('update:fontSize', $event)"
    />

    <input
      v-if="canImportFonts"
      ref="fileInputEl"
      class="hidden"
      type="file"
      accept=".ttf,.otf"
      multiple
      @change="onImportFiles"
    >
    <Teleport
      v-if="readerRootEl"
      :to="readerRootEl"
    >
      <div class="contents">
      <button
        v-if="isScriptMaskShown"
        class="absolute inset-0 z-[70] cursor-default border-0 bg-black/20 p-0"
        type="button"
        data-reader-overlay
        :aria-label="t('reader.close', 'Close')"
        @pointerdown="onScriptMaskPointerDown"
        @pointerup="onScriptMaskPointerUp"
        @pointercancel="onScriptMaskPointerUp"
        @click="onScriptMaskClick"
      />
      <Transition name="pop-scale">
      <div
        v-if="isScriptMenuOpen"
        ref="scriptMenuEl"
        class="pop-scale flex flex-col gap-1 pop-origin-top-end thin-scrollbar min-w-56 max-w-72 max-h-60 overflow-y-auto rounded-md border bg-popover p-2 text-foreground shadow-md"
        data-reader-overlay
        :dir="scriptTriggerDir"
        :style="scriptMenuStyle"
        @pointerdown.stop
      >
        <button
          v-for="option in GOOGLE_FONT_SCRIPT_OPTIONS"
          :key="option.id"
          class="flex w-full items-center gap-2 rounded px-2 py-1.5 text-start hover:bg-accent"
          :class="isSubsetSelected(option.id) ? 'bg-accent' : ''"
          :aria-checked="isSubsetSelected(option.id)"
          role="menuitemcheckbox"
          type="button"
          @click="toggleSubset(option.id)"
        >
          <span class="min-w-0 flex-1">
            <span class="block text-sm">{{ t(option.titleKey, option.fallbackTitle) }}</span>
            <span class="mt-0.5 block text-xs text-muted-foreground">{{ t(option.descriptionKey, option.fallbackDescription) }}</span>
          </span>
          <Check
            class="size-4 shrink-0 text-primary"
            :class="isSubsetSelected(option.id) ? 'opacity-100' : 'opacity-0'"
          />
        </button>
      </div>
      </Transition>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.font-preview-shimmer {
  color: transparent;
  -webkit-text-fill-color: transparent;
  background-image: linear-gradient(
    100deg,
    var(--muted-foreground) 20%,
    var(--foreground) 50%,
    var(--muted-foreground) 80%
  );
  background-size: 200% 100%;
  background-clip: text;
  -webkit-background-clip: text;
  animation: font-preview-shimmer 1.4s ease-in-out infinite;
}

@keyframes font-preview-shimmer {
  0% {
    background-position: 100% 0;
  }

  100% {
    background-position: -100% 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .font-preview-shimmer {
    animation: none;
  }
}
</style>
