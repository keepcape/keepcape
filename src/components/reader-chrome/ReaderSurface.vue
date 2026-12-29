<script setup lang="ts">
import { shelfPorts } from '@/components/bookshelf/shelfPorts'
import {
  EventNames,
  type NavPoint,
  type PageChangeOptions,
  type Reader,
  type Theme,
} from '@foxycape/core/kernal'
import type { IMarker } from '@/services/mark/IMarker'
import type { Mark } from '@/services/mark/Mark'
import { ChevronLeft, X } from '@lucide/vue'
import { computed, defineAsyncComponent, inject, markRaw, nextTick, onBeforeUnmount, onMounted, provide, ref, shallowRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { Button } from '@/components/ui/button'
import { PanelResizer } from '@/components/ui/panel-resizer'
import { useDismissOnOutside } from '@/composables/useDismissOnOutside'
import { useHistoryLayer } from '@/composables/useHistoryLayer'
import { useLocale } from '@/i18n'
import { getHostContext, hasHostContext } from '@/hostContext'
import { toAiTranslatorDeps, toFulltextTranslatePrefsHost, toFulltextTranslateRuntimeDeps, toReaderChromePorts } from '@/hostPorts'
import { createReaderChrome, type ReaderChromeHandle } from '@/reader/createReaderChrome'
import type { ReaderOpenSession } from '@/reader/readerOpenSession'
import type { ITranslateMarker } from '@/services/translator/ITranslateMarker'
import type { ISearcher } from '@/services/search'
import { BOOK_LAYOUT_DIR_KEY, BOOK_TEXT_DIR_KEY, resolveUiTextDirection } from './textDirection'
import { isWindowCaptionColumn } from '@/window/captionSide'
import { FORMAT_CHROME_KEY, emptyProgress } from '@/reader-api/interaction/formatChrome'
import { FULLTEXT_TOC_TRANSLATE_CHANGE, type TranslationDisplayMode } from '@/fulltext-translate/types'
import {
  getFulltextTextScopeFromContext,
  type FulltextCompatContext,
  type FulltextTextScope,
} from '@/fulltext-api/compat'
import { canCreateTextTranslator } from '@/fulltext-translate/createTextTranslator'
import type { FulltextTranslateController } from '@/fulltext-translate/FulltextTranslateController'
import { SpeechLocation } from '@/services/tts/TtsSettings'
import { TtsEventNames } from '@/services/tts/TtsEventNames'
import { TtsShortcutController } from '@/services/tts/TtsShortcutController'
import type { ITextToSpeech } from '@/services/tts/ITextToSpeech'
import type { ITtsTextProvider } from '@/services/tts/ITtsTextProvider'
import { saveTtsProgress } from '@/services/tts/ttsProgress'
import {
  resolveTtsListenLayer,
  shouldParkTtsWhenFulltextChanges,
  type ParkedTtsResume,
} from '@/services/tts/parkTtsForFulltext'
import { clearTtsPlaybackOwner, setTtsPlaybackOwner, setTtsRevealHandler } from '@/services/tts/ttsPlaybackOwner'
import { useSettingsStore } from '@/stores/useSettingsStore'
import { useWorkspaceStore } from '@/stores/useWorkspaceStore'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { isShelfAddableSource } from '@/bookshelf/fileHandle'
import { provideReaderDismissMask, useAppWindowControls, useSafeArea } from '@/composables'
import AppWindowCaptionInset from '@/components/window/AppWindowCaptionInset.vue'
import { useWindowDrag } from '@/window/windowDrag'
import AdaptiveReaderMenu from './AdaptiveReaderMenu.vue'
import AiCitationReturnCapsule from './ai/AiCitationReturnCapsule.vue'
import BottomBar from './BottomBar.vue'
import { FOOTER_BAR_PX } from './constants'
import EmptyTabView from './EmptyTabView.vue'
import FlipPageButtons from './FlipPageButtons.vue'
import SidebarToggleIcon from './SidebarToggleIcon.vue'
import TitleBar from './TitleBar.vue'
import { bindReaderClick } from './composables/useReaderClick'
import { createReaderChromeState } from './composables/useReaderChromeState'
import { useReadingStatusBar } from './composables/useReadingStatusBar'
import { useSystemBarsContentStyle } from './composables/useSystemBarsContentStyle'
import { isReaderThemeDark, resolveHostReaderThemeName } from '@/theme'
import { useFlipPageButtons } from './composables/useFlipPageButtons'
import { usePanelResize } from './composables/usePanelResize'
import type { AiDraft } from '@/ai/chat/types'
import type { AnnotationShareRequest } from './panels/annotationShare'
import { generateShareComment, type ShareCommentDeps, type ShareCommentRequest } from '@/services/share/card/generateShareComment'
import { loadAiReplyLanguage } from '@/ai/chat/aiPrefs'
import { resolveShareImage } from '@/services/share/card/resolveShareImage'
import type { ShareCardDraft } from '@/services/share/card/types'
import { getReaderRelatedId } from '@/ai/chat/gotoCitation'
import { getSimpleId } from '@/reader-api/getSimpleId'
import { resolveOpenedTabTitle } from '@/reader/openSource'
import { readTabCover } from '@/tabs/readTabCover'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import ProgressScrubber from './compact/ProgressScrubber.vue'
import MarkNotesPanel from './mark/MarkNotesPanel.vue'
import ReaderSettingsPanel from './settings/ReaderSettingsPanel.vue'
import FulltextTranslateSettings from '@/components/fulltext/FulltextTranslateSettings.vue'
import TtsExtractLayer from '@/components/tts/TtsExtractLayer.vue'
import TtsSettingsPanel from '@/components/tts/TtsSettingsPanel.vue'

const SearchBar = defineAsyncComponent(() => import('./search/SearchBar.vue'))
const TocPanel = defineAsyncComponent(() => import('./panels/TocPanel.vue'))
const MarksPanel = defineAsyncComponent(() => import('./panels/MarksPanel.vue'))
const MarkToolbar = defineAsyncComponent(() => import('./mark/MarkToolbar.vue'))
const ShareCardEditor = defineAsyncComponent(() => import('@/components/share/ShareCardEditor.vue'))

let readerChrome: ReaderChromeHandle | null = null

const chromePorts = () => {
  if (!hasHostContext()) {
    return null
  }
  return toReaderChromePorts(getHostContext())
}

const ensureReaderChrome = (reader: Reader) => {
  const ports = chromePorts()
  if (!ports) {
    readerChrome = null
    return null
  }
  readerChrome = createReaderChrome(reader, ports)
  return readerChrome
}

const loadTts = async () => {
  if (readerChrome) {
    return readerChrome.getTts()
  }
  return getHostContext().services.tts.get()
}

const loadTtsTextProvider = async (
  ...args: Parameters<typeof import('@/services/tts/providers/text/getTtsTextProvider').getTtsTextProvider>
) => {
  const { getTtsTextProvider } = await import('@/services/tts/providers/text/getTtsTextProvider')
  return getTtsTextProvider(...args)
}

const props = defineProps<{
  reader: Reader | null
  openSession?: ReaderOpenSession | null
  columnId?: string
  tabId?: string
  isEmpty?: boolean
  isReady?: boolean
  getTranslationHint?: () => string | undefined | Promise<string | undefined>
}>()

const emit = defineEmits<{
  close: []
  openFile: [file: File]
  openFromShelf: []
  openSample: []
}>()

const { t, language } = useLocale()
const { onCaptionDoubleClick, captionHostDir, captionSide } = useAppWindowControls(
  hasHostContext()
    ? { appWindow: getHostContext().appWindow, device: getHostContext().device }
    : undefined,
)
const { dragAttrs, noDragAttrs } = useWindowDrag()
const workspace = useWorkspaceStore()
const bookshelf = useBookshelfStore()
const settings = useSettingsStore()
const { fixedLeftContainer, fixedRightContainer, showBottomBar } = storeToRefs(settings)
const hostEl = ref<HTMLElement | null>(null)
const contentHostEl = ref<HTMLElement | null>(null)
const layoutRowEl = ref<HTMLElement | null>(null)
const leftPanelEl = ref<HTMLElement | null>(null)
const rightPanelEl = ref<HTMLElement | null>(null)
const chrome = createReaderChromeState(hostEl)
const formatChrome = inject(FORMAT_CHROME_KEY, shallowRef(null))
const closeChromeOverlays = chrome.closeOverlays
chrome.closeOverlays = () => {
  closeChromeOverlays()
  formatChrome.value?.dismissOverlay?.()
}
const {
  isActive: readerDismissMaskActive,
  bind: bindReaderDismissMask,
  onPointerDown: onDismissMaskPointerDown,
  onPointerUp: onDismissMaskPointerUp,
  onPointerCancel: onDismissMaskPointerCancel,
  onClick: onDismissMaskClick,
} = provideReaderDismissMask()
const bookTextDir = computed(() => formatChrome.value?.bookTextDirection ?? 'ltr')
const chromeTextDir = computed(() => formatChrome.value?.chromeTextDirection ?? resolveUiTextDirection())
const uiTextDir = computed(() => {
  void language.value
  return resolveUiTextDirection()
})
provide(BOOK_TEXT_DIR_KEY, chromeTextDir)
provide(BOOK_LAYOUT_DIR_KEY, bookTextDir)
const scrubPercent = ref(0)
const scrubChapterLabel = ref('')
const isEmpty = computed(() => props.isEmpty === true)
const canAddOpenedBookToShelf = computed(() => {
  const tabId = props.tabId
  if (!tabId) {
    return false
  }
  const tab = workspace.tabs[tabId]
  if (!tab || typeof tab.payload?.bookshelfId === 'number') {
    return false
  }
  return isShelfAddableSource(tab.url)
})
const onAddOpenedBookToShelf = () => {
  const tabId = props.tabId
  if (!tabId) {
    return
  }
  void bookshelf.requestAddOpenedBookToShelf(shelfPorts(), tabId)
}
const isReady = computed(() => props.isReady !== false)
const supportsReadingFormat = computed(() => formatChrome.value?.supportsReadingFormat === true)
const isSidebarOpen = computed(() =>
  props.columnId ? workspace.isSidebarOpen(props.columnId) : false,
)
const isCaptionColumn = computed(() =>
  isWindowCaptionColumn(
    props.columnId,
    workspace.columns.map((column) => column.id),
    captionSide.value,
    uiTextDir.value,
  ),
)
const isActiveSurface = computed(() => {
  if (!props.columnId || !props.tabId) {
    return true
  }
  if (workspace.activeColumnId !== props.columnId) {
    return false
  }
  return workspace.getColumn(props.columnId)?.activeTabId === props.tabId
})
const statusBarHidden = computed(
  () =>
    workspace.view === 'workspace' &&
    isActiveSurface.value &&
    !isEmpty.value &&
    !chrome.showSystemStatusBar.value,
)
useReadingStatusBar(
  statusBarHidden,
  hasHostContext() ? getHostContext().setSystemStatusBarHidden : undefined,
)

const readerThemePorts = () =>
  hasHostContext()
    ? { settings: getHostContext().settings, device: getHostContext().device }
    : undefined
const hostReaderThemeName = () => resolveHostReaderThemeName(readerThemePorts())
const readerThemeName = ref(hostReaderThemeName())
let unbindReaderTheme: (() => void) | undefined
const bindReaderTheme = (current: Reader | null) => {
  unbindReaderTheme?.()
  unbindReaderTheme = undefined
  if (!current) {
    readerThemeName.value = hostReaderThemeName()
    return
  }
  readerThemeName.value = current.options?.themeName || hostReaderThemeName()
  const onThemeChange = (theme?: Theme) => {
    readerThemeName.value = theme?.name || current.options?.themeName || hostReaderThemeName()
  }
  current.events.on(EventNames.ThemeChange, onThemeChange)
  unbindReaderTheme = () => current.events.off(EventNames.ThemeChange, onThemeChange)
}
watch(() => props.reader, (current) => bindReaderTheme(current), { immediate: true })
onBeforeUnmount(() => unbindReaderTheme?.())
useSystemBarsContentStyle(
  () => ({
    active:
      workspace.view === 'workspace' &&
      isActiveSurface.value &&
      !isEmpty.value &&
      !!props.reader,
    contentDark: isReaderThemeDark(readerThemeName.value),
    appChromeCoversBars: false,
  }),
  hasHostContext() ? getHostContext().setSystemBarsContentStyle : undefined,
)

const closeFloatMenus = () => {
  chrome.setFloatMenus(false)
}
const { leftWidth, rightWidth, beginResize } = usePanelResize({
  hostEl,
  dirEl: layoutRowEl,
  isResizing: chrome.isResizing,
})

const isLeftFixed = computed(() => !chrome.isCompact.value && fixedLeftContainer.value)
const isRightFixed = computed(() => !chrome.isCompact.value && fixedRightContainer.value)
const showDesktopToc = computed(() => chrome.showToc.value && !chrome.isCompact.value)
const showDesktopMarks = computed(() => chrome.showMarks.value && !chrome.isCompact.value)
const showPinButtons = computed(() => !chrome.isCompact.value)
const compactSheetBottomOffset = computed(() =>
  chrome.showFloatMenus.value ? 'var(--chrome-bottom-float-safe)' : '0px',
)
const floatPanelClass = 'absolute z-30'
const floatPanelInnerClass =
  'flex h-full min-h-0 flex-col overflow-hidden rounded-xl border bg-card shadow-lg'

const dockedLeftStyle = computed(() => ({
  width: `${leftWidth.value}px`,
}))

const dockedRightStyle = computed(() => ({
  width: `${rightWidth.value}px`,
}))

const floatLeftStyle = computed(() => ({
  width: `${leftWidth.value}px`,
  top: '0.5rem',
  bottom: '0.5rem',
  insetInlineStart: '0.5rem',
}))

const floatRightStyle = computed(() => ({
  width: `${rightWidth.value}px`,
  top: '0.5rem',
  bottom: '0.5rem',
  insetInlineEnd: '0.5rem',
}))

const marker = shallowRef<IMarker | null>(null)
const translateMarker = shallowRef<ITranslateMarker | null>(null)
const searcher = shallowRef<ISearcher | null>(null)
const tts = shallowRef<ITextToSpeech | null>(null)
const ttsTextProvider = shallowRef<ITtsTextProvider | null>(null)
const ttsVisible = ref(false)
const ttsLoading = ref(false)
const ttsExtracting = ref<{ total: number; index: number; text: string } | null>(null)
const fulltextController = shallowRef<FulltextTranslateController | null>(null)
const fulltextEnabled = ref(false)
const fulltextBusy = ref(false)
const chapterTranslateProgress = ref<{ translated: number; total: number } | null>(null)
const showAiSwitchedHint = ref(false)
let aiSwitchedTimer: ReturnType<typeof setTimeout> | undefined
const fulltextDisplayMode = ref<TranslationDisplayMode>('internal-comparison')
const showFulltextSettings = ref(false)
const showTtsSettings = ref(false)
const fulltextSettingsRequest = ref(0)
const pendingTtsResume = ref<ParkedTtsResume | null>(null)
const suppressTtsRestart = ref(false)
const searchInTranslation = ref(false)
const ttsInTranslation = ref(false)
const desktopSearchBar = ref<{ forceResearch: () => Promise<void> } | null>(null)
const compactSearchBar = ref<{ forceResearch: () => Promise<void> } | null>(null)
const searchOpen = ref(false)
const notesOverlayMarkId = ref('')
const notesOverlayExpanded = ref(false)
const notesOverlayMode = ref<'add' | 'list' | 'edit'>('list')
const shownNotesMarkId = ref('')
const shownNotesMode = ref<'add' | 'list' | 'edit'>('list')

watch(
  () => [notesOverlayMarkId.value, notesOverlayMode.value] as const,
  ([markId, mode]) => {
    if (!markId) {
      notesOverlayExpanded.value = false
      return
    }
    shownNotesMarkId.value = markId
    shownNotesMode.value = mode
  },
)

const toggleSidebar = () => {
  if (!props.columnId) {
    return
  }
  const willOpen = !workspace.isSidebarOpen(props.columnId)
  if (willOpen && chrome.isCompact.value) {
    closeFloatMenus()
    showFulltextSettings.value = false
    showTtsSettings.value = false
  }
  workspace.toggleSidebar(props.columnId)
}
const marksTab = ref<'notes' | 'highlights' | 'translates' | 'explains' | 'lookups'>('highlights')
const marksTabRevision = ref(0)
let unbindClick: (() => void) | undefined
let unbindInput: (() => void) | undefined
let unbindReader: (() => void) | undefined
let ttsShortcuts: TtsShortcutController | undefined
let fulltextReader: Reader | null = null
let fulltextGeneration = 0

const flipButtons = useFlipPageButtons({
  getReader: () => props.reader,
  hostEl: contentHostEl,
  canHover: chrome.canHover,
  isCompact: chrome.isCompact,
  readFlipState: (reader) => formatChrome.value?.readFlipState(reader) ?? Promise.resolve({
    previous: false,
    next: false,
    rtl: false,
    enabled: false,
  }),
})

const getMarker = () => marker.value ?? undefined
const getTranslateMarker = () => translateMarker.value ?? undefined

const disposeMarker = async () => {
  notesOverlayMarkId.value = ''
  if (!marker.value) {
    return
  }
  await marker.value.dispose()
  marker.value = null
  if (props.reader) {
    readerChrome?.clearMarker(props.reader)
  }
}

const disposeTranslateMarker = async () => {
  if (!translateMarker.value) {
    return
  }
  await translateMarker.value.dispose()
  translateMarker.value = null
}

const disposeSearcher = async () => {
  searchOpen.value = false
  if (!searcher.value) {
    return
  }
  await searcher.value.dispose()
  searcher.value = null
}

const createFulltextCompat = (getPreferTranslationText: () => boolean): FulltextCompatContext | undefined => {
  const controller = fulltextController.value
  if (!controller) {
    return undefined
  }
  return {
    getDisplayMode: controller.getDisplayMode,
    isEnabled: () => fulltextEnabled.value,
    getPreferTranslationText,
  }
}

const getSearchFulltextCompat = () => createFulltextCompat(() => searchInTranslation.value)

const getTtsFulltextCompat = () => createFulltextCompat(() => ttsInTranslation.value)

const getTtsTextScope = (): FulltextTextScope => {
  const compat = getTtsFulltextCompat()
  return compat ? getFulltextTextScopeFromContext(compat) : {}
}

const disposeFulltext = async (expectedGeneration?: number) => {
  if (expectedGeneration != null && expectedGeneration !== fulltextGeneration) {
    return
  }
  const controller = fulltextController.value
  fulltextController.value = null
  fulltextReader = null
  fulltextEnabled.value = false
  fulltextBusy.value = false
  showFulltextSettings.value = false
  if (!controller) {
    return
  }
  await controller.dispose()
}

const persistTtsProgress = () => {
  const reader = props.reader
  const utterance = tts.value?.currentUtterance
  const simpleId = reader ? getSimpleId(reader) : ''
  const url = utterance?.extra?.url || pendingTtsResume.value?.url
  if (!simpleId || !url) {
    return
  }
  void saveTtsProgress(hasHostContext() ? getHostContext().storage.kv : undefined, simpleId, {
    url,
    offset: utterance?.extra?.offset ?? pendingTtsResume.value?.offset ?? 0,
    layer:
      ttsInTranslation.value ||
      utterance?.isTranslationText ||
      pendingTtsResume.value?.wantTranslation
        ? 'translation'
        : 'original',
  })
}

const mapTtsResumeOffset = async (
  url: string,
  offset: number,
  fromTranslation: boolean,
  toTranslation: boolean,
) => {
  const reader = props.reader
  if (!reader) {
    return offset
  }
  const mapOffset = formatChrome.value?.mapTtsOffset
  if (!mapOffset) {
    return offset
  }
  return mapOffset(reader, url, offset, fromTranslation, toTranslation)
}

const resolveTtsInstanceId = (reader: Reader) => {
  const renderer = reader.getRenderer?.()
  return reader.context?.id ?? renderer?.id ?? ''
}

const ownsActiveTts = (instance?: ITextToSpeech | null, reader?: Reader | null) => {
  const current = instance ?? tts.value
  const target = reader ?? props.reader
  if (!current?.textProvider || !target) {
    return false
  }
  const readerId = resolveTtsInstanceId(target)
  return !!readerId && current.textProvider.instanceId === readerId
}

const currentPlaybackOwner = () => {
  if (!props.columnId || !props.tabId) {
    return null
  }
  return { columnId: props.columnId, tabId: props.tabId }
}

const syncOwnedTtsUi = (instance: ITextToSpeech) => {
  if (!ownsActiveTts(instance)) {
    ttsVisible.value = false
    ttsLoading.value = false
    return
  }
  ttsVisible.value = !!instance.visible
  ttsLoading.value = !!instance.loading
}

const onTtsVisibility = () => {
  const instance = tts.value
  if (!instance || !ownsActiveTts(instance)) {
    ttsVisible.value = false
    return
  }
  ttsVisible.value = !!instance.visible
  ttsLoading.value = !!instance.loading
  persistTtsProgress()
}

const onTtsSpeechEnd = (payload?: { pendingLength?: number }) => {
  if ((payload?.pendingLength ?? 0) > 0) {
    onTtsVisibility()
    return
  }
  persistTtsProgress()
  void closeTts()
}

const onTtsLoading = (loading?: boolean) => {
  if (!ownsActiveTts()) {
    ttsLoading.value = false
    return
  }
  ttsLoading.value = typeof loading === 'boolean' ? loading : !!tts.value?.loading
}

const bindTtsEvents = (instance: ITextToSpeech) => {
  instance.events.on(TtsEventNames.SpeechStart, onTtsVisibility)
  instance.events.on(TtsEventNames.SpeechPause, onTtsVisibility)
  instance.events.on(TtsEventNames.SpeechEnd, onTtsSpeechEnd)
  instance.events.on(TtsEventNames.SpeechCanceled, onTtsVisibility)
  instance.events.on(TtsEventNames.SpeechLoading, onTtsLoading)
}

const unbindTtsEvents = (instance: ITextToSpeech) => {
  instance.events.off(TtsEventNames.SpeechStart, onTtsVisibility)
  instance.events.off(TtsEventNames.SpeechPause, onTtsVisibility)
  instance.events.off(TtsEventNames.SpeechEnd, onTtsSpeechEnd)
  instance.events.off(TtsEventNames.SpeechCanceled, onTtsVisibility)
  instance.events.off(TtsEventNames.SpeechLoading, onTtsLoading)
}

const disposeLocalTtsProvider = async () => {
  const instance = tts.value
  const provider = ttsTextProvider.value
  if (!provider) {
    return
  }
  if (instance?.textProvider === provider) {
    return
  }
  await provider.dispose()
  ttsTextProvider.value = null
}

const disposeTtsProvider = async () => {
  const instance = tts.value
  const provider = ttsTextProvider.value
  const owner = currentPlaybackOwner()
  if (instance) {
    unbindTtsEvents(instance)
    if (ownsActiveTts(instance) && instance.visible) {
      await instance.cancel()
    }
  }
  if (provider) {
    await provider.dispose()
  }
  if (owner) {
    clearTtsPlaybackOwner(owner)
  }
  ttsTextProvider.value = null
  ttsVisible.value = false
  ttsLoading.value = false
  cancelExtractProgress()
  ttsExtracting.value = null
}

const claimTtsProvider = async (reader: Reader, instance: ITextToSpeech) => {
  await disposeLocalTtsProvider()
  if (instance.textProvider?.instanceId === resolveTtsInstanceId(reader)) {
    ttsTextProvider.value = markRaw(instance.textProvider)
    setTtsPlaybackOwner(currentPlaybackOwner())
    return
  }
  if (instance.textProvider && (instance.visible || instance.speaking)) {
    await instance.cancel()
  }
  const provider = await loadTtsTextProvider(reader, {
    getHighlightWord: () => instance.settings.highlightWord,
    fulltext: getTtsFulltextCompat(),
  })
  if (!provider) {
    ttsTextProvider.value = null
    clearTtsPlaybackOwner(currentPlaybackOwner())
    return
  }
  await instance.changeTtsTextProvider(provider)
  ttsTextProvider.value = markRaw(provider)
  setTtsPlaybackOwner(currentPlaybackOwner())
}

const attachTts = async (reader: Reader, options?: { force?: boolean }) => {
  const instance = await loadTts()
  unbindTtsEvents(instance)
  const readerId = resolveTtsInstanceId(reader)
  const singleton = instance.textProvider
  const isBusy = instance.visible || instance.speaking

  if (singleton?.instanceId === readerId) {
    if (ttsTextProvider.value && ttsTextProvider.value !== singleton) {
      await ttsTextProvider.value.dispose()
    }
    ttsTextProvider.value = markRaw(singleton)
    setTtsPlaybackOwner(currentPlaybackOwner())
    bindTtsEvents(instance)
    tts.value = markRaw(instance)
    syncOwnedTtsUi(instance)
    return
  }

  if (!options?.force && isBusy && singleton) {
    if (ttsTextProvider.value?.instanceId !== readerId) {
      await disposeLocalTtsProvider()
      const provider = await loadTtsTextProvider(reader, {
        getHighlightWord: () => instance.settings.highlightWord,
        fulltext: getTtsFulltextCompat(),
      })
      ttsTextProvider.value = provider ? markRaw(provider) : null
    }
    bindTtsEvents(instance)
    tts.value = markRaw(instance)
    ttsVisible.value = false
    ttsLoading.value = false
    return
  }

  if (!options?.force && singleton && !isBusy) {
    await disposeLocalTtsProvider()
    const provider = await loadTtsTextProvider(reader, {
      getHighlightWord: () => instance.settings.highlightWord,
      fulltext: getTtsFulltextCompat(),
    })
    ttsTextProvider.value = provider ? markRaw(provider) : null
    bindTtsEvents(instance)
    tts.value = markRaw(instance)
    ttsVisible.value = false
    ttsLoading.value = false
    return
  }

  await claimTtsProvider(reader, instance)
  bindTtsEvents(instance)
  tts.value = markRaw(instance)
  syncOwnedTtsUi(instance)
}

let extractProgressFrame = 0
let pendingExtractProgress: { total: number; index: number; text: string } | null = null

const cancelExtractProgress = () => {
  pendingExtractProgress = null
  if (extractProgressFrame) {
    cancelAnimationFrame(extractProgressFrame)
    extractProgressFrame = 0
  }
}

const onTtsExtractProgress = async (total: number, index: number, _url: string, text: string) => {
  pendingExtractProgress = { total, index, text }
  if (extractProgressFrame) {
    return
  }
  extractProgressFrame = requestAnimationFrame(() => {
    extractProgressFrame = 0
    const pending = pendingExtractProgress
    pendingExtractProgress = null
    if (pending) {
      ttsExtracting.value = pending
    }
  })
}

const startTts = async (location?: SpeechLocation) => {
  const reader = props.reader
  if (!reader) {
    return
  }
  ttsLoading.value = true
  if (formatChrome.value?.trackTtsExtract) {
    ttsExtracting.value = { total: 0, index: 0, text: '' }
  }
  try {
    let instance = tts.value ?? (await loadTts())
    if (!ownsActiveTts(instance, reader) || !ttsTextProvider.value) {
      await attachTts(reader, { force: true })
      instance = tts.value ?? instance
    }
    if (!ownsActiveTts(instance, reader)) {
      ttsLoading.value = false
      return
    }
    ttsLoading.value = true
    const title = reader.context?.getTitle?.() || reader.context?.metadata?.title
    const artist = (reader.context?.metadata?.author ?? []).filter(Boolean).join(' / ')
    const cover = (props.tabId ? workspace.tabs[props.tabId]?.cover : undefined) ?? (await readTabCover(reader))
    instance.setNowPlaying({ title, artist, cover })
    const metadata = { title, cover }
    if (location) {
      const utterances = await instance.textProvider?.getTexts(location, {
        extractingCallback: onTtsExtractProgress,
      })
      if (!utterances?.length) {
        syncOwnedTtsUi(instance)
        return
      }
      await instance.play({ utterances, forcePlay: true, metadata })
    } else {
      await instance.play({ forcePlay: true, extractingCallback: onTtsExtractProgress, metadata })
    }
    syncOwnedTtsUi(instance)
  } catch {
    ttsLoading.value = false
  } finally {
    cancelExtractProgress()
    ttsExtracting.value = null
  }
}

const closeTts = async () => {
  pendingTtsResume.value = null
  suppressTtsRestart.value = false
  closeTtsSettings()
  await tts.value?.cancel()
  clearTtsPlaybackOwner(currentPlaybackOwner())
  ttsVisible.value = false
  ttsLoading.value = false
}

let ttsSpaceBusy = false

const toggleTtsBySpace = async () => {
  if (ttsSpaceBusy || ttsLoading.value || ttsExtracting.value || pendingTtsResume.value) {
    return
  }
  ttsSpaceBusy = true
  try {
    const instance = tts.value ?? (await loadTts())
    if (instance.loading) {
      return
    }
    if (instance.speaking && !instance.paused) {
      await instance.pause()
      return
    }
    if (instance.paused) {
      await instance.resume()
      return
    }
    await startTts()
  } finally {
    ttsSpaceBusy = false
  }
}

const attachSearcher = async (reader: Reader) => {
  await disposeSearcher()
  if (!hasHostContext()) {
    searcher.value = null
    return
  }
  const chromeHandle = readerChrome ?? ensureReaderChrome(reader)
  const created = chromeHandle
    ? await chromeHandle.attachSearcher(reader, getSearchFulltextCompat())
    : null
  searcher.value = created ? markRaw(created) : null
}

const forceResearchIfOpen = async () => {
  if (!searchOpen.value) {
    return
  }
  await desktopSearchBar.value?.forceResearch()
  await compactSearchBar.value?.forceResearch()
}

const isTtsActive = () =>
  !!tts.value?.visible || !!ttsVisible.value || !!tts.value?.speaking || !!pendingTtsResume.value

const captureTtsResume = (): ParkedTtsResume | null => {
  const utterance = tts.value?.currentUtterance ?? tts.value?.getTexts()[0]
  const url = utterance?.extra?.url || getVisibleDocUrl() || pendingTtsResume.value?.url || ''
  if (!url) {
    return pendingTtsResume.value
  }
  return {
    url,
    offset: utterance?.extra?.offset ?? pendingTtsResume.value?.offset ?? 0,
    fromTranslation:
      utterance?.isTranslationText === true ||
      ttsInTranslation.value ||
      pendingTtsResume.value?.fromTranslation === true,
    wantTranslation: true,
  }
}

const ensureFulltextTtsProvider = async () => {
  const reader = props.reader
  const instance = tts.value
  if (!reader || !instance || !ownsActiveTts(instance, reader)) {
    return
  }
  const provider = await loadTtsTextProvider(reader, {
    getHighlightWord: () => instance.settings.highlightWord,
    fulltext: getTtsFulltextCompat(),
  })
  if (!provider || provider === ttsTextProvider.value) {
    return
  }
  if (ttsTextProvider.value && ttsTextProvider.value !== instance.textProvider) {
    await ttsTextProvider.value.dispose()
  }
  await instance.changeTtsTextProvider(provider)
  ttsTextProvider.value = markRaw(provider)
  setTtsPlaybackOwner(currentPlaybackOwner())
}

const waitForTtsUtterances = async (location: SpeechLocation) => {
  const provider = tts.value?.textProvider
  if (!provider) {
    return []
  }
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const utterances = await provider.getTexts(location)
    if (utterances.length > 0) {
      return utterances
    }
    await new Promise<void>((resolve) => {
      window.setTimeout(resolve, 80)
    })
  }
  return []
}

const parkTtsForTranslation = async () => {
  if (!isTtsActive()) {
    return
  }
  const captured = captureTtsResume()
  if (!captured) {
    return
  }
  pendingTtsResume.value = captured
  suppressTtsRestart.value = true
  ttsInTranslation.value = resolveTtsListenLayer({
    fulltextEnabled: true,
    displayMode: fulltextDisplayMode.value,
    preferTranslation: true,
  })
  persistTtsProgress()
  if (tts.value?.speaking && !tts.value.paused) {
    await tts.value.pause()
  }
  await tts.value?.clearQueueKeepingVisible()
}

const resumeParkedTts = async (docUrl?: string) => {
  const pending = pendingTtsResume.value
  if (!pending) {
    return
  }
  const visibleUrl = getVisibleDocUrl()
  if (docUrl && pending.url !== docUrl && docUrl !== visibleUrl) {
    return
  }
  ttsInTranslation.value = resolveTtsListenLayer({
    fulltextEnabled: fulltextEnabled.value,
    displayMode: fulltextDisplayMode.value,
    preferTranslation: pending.wantTranslation,
  })
  await ensureFulltextTtsProvider()
  const offset = await mapTtsResumeOffset(
    pending.url,
    pending.offset,
    pending.fromTranslation,
    ttsInTranslation.value,
  )
  const location = new SpeechLocation(pending.url, offset)
  const utterances = await waitForTtsUtterances(location)
  if (utterances.length === 0) {
    return
  }
  pendingTtsResume.value = null
  suppressTtsRestart.value = false
  persistTtsProgress()
  await startTts(location)
}

const restartTtsIfPlaying = async () => {
  if (suppressTtsRestart.value) {
    return
  }
  if (!isTtsActive()) {
    return
  }
  const utterance = tts.value?.currentUtterance
  const url = utterance?.extra?.url || getVisibleDocUrl()
  const fromTranslation = utterance?.isTranslationText === true || ttsInTranslation.value
  ttsInTranslation.value = resolveTtsListenLayer({
    fulltextEnabled: fulltextEnabled.value,
    displayMode: fulltextDisplayMode.value,
    preferTranslation: ttsInTranslation.value,
  })
  const toTranslation = ttsInTranslation.value
  let offset = utterance?.extra?.offset ?? 0
  if (url) {
    offset = await mapTtsResumeOffset(url, offset, fromTranslation, toTranslation)
  }
  persistTtsProgress()
  await tts.value?.cancel()
  await startTts(url ? new SpeechLocation(url, offset) : undefined)
}

const getVisibleDocUrl = () => {
  const reader = props.reader
  if (!reader) {
    return ''
  }
  return formatChrome.value?.readVisibleDocUrl(reader) ?? ''
}

const showLaterTranslateHint = computed(() => fulltextEnabled.value && fulltextBusy.value)

const laterHintText = computed(() => {
  const progress = chapterTranslateProgress.value
  if (progress && progress.total > 0) {
    const percent = Math.round((progress.translated / progress.total) * 100)
    return t('reader.fulltextTranslateChapterProgress', '{percent}%', { percent })
  }
  return t('reader.fulltextTranslatingChapter', 'Translating this chapter…')
})

const hideAiSwitchedHint = () => {
  showAiSwitchedHint.value = false
  if (aiSwitchedTimer != null) {
    clearTimeout(aiSwitchedTimer)
    aiSwitchedTimer = undefined
  }
}

const showSwitchedToAi = () => {
  hideAiSwitchedHint()
  showAiSwitchedHint.value = true
  aiSwitchedTimer = setTimeout(() => {
    showAiSwitchedHint.value = false
    aiSwitchedTimer = undefined
  }, 4000)
}

const { insets } = useSafeArea()

const laterHintBottomPx = computed(() => 12 + insets.bottom)

const resumeTtsAfterChapter = async (url: string) => {
  await resumeParkedTts(url)
}

const onFulltextTranslateStart = () => {
  void parkTtsForTranslation()
}

const openTtsSettings = () => {
  if (!chrome.isCompact.value || !tts.value) {
    return
  }
  closeExclusiveCompactPanels()
  closeFloatMenus()
  showTtsSettings.value = true
}

const closeTtsSettings = () => {
  showTtsSettings.value = false
}

const openFulltextSettings = () => {
  if (chrome.isCompact.value) {
    closeExclusiveCompactPanels()
    closeFloatMenus()
  } else {
    chrome.showSettings.value = false
    fulltextSettingsRequest.value += 1
  }
  showFulltextSettings.value = true
}

const closeFulltextSettings = () => {
  showFulltextSettings.value = false
}

const syncSearchAndTtsAfterTranslationChange = async () => {
  await forceResearchIfOpen()
  await restartTtsIfPlaying()
}

const onTtsInTranslationChange = async (value: boolean) => {
  ttsInTranslation.value = value
  await restartTtsIfPlaying()
}

const createFulltextController = async (reader: Reader) => {
  const [
    { FulltextTranslateController },
    { createFulltextPrefsHostDeps },
  ] = await Promise.all([
    import('@/fulltext-translate/FulltextTranslateController'),
    import('@/fulltext-translate/createFulltextPrefsHostDeps'),
  ])
  const host = getHostContext()
  const controller = new FulltextTranslateController(reader, {
    prefsDeps: createFulltextPrefsHostDeps(toFulltextTranslatePrefsHost(host)),
    runtime: toFulltextTranslateRuntimeDeps(host),
    getText: t,
    onBusyChange: (isBusy) => {
      fulltextBusy.value = isBusy
      if (isBusy) {
        hideAiSwitchedHint()
      } else {
        chapterTranslateProgress.value = null
      }
      if (!isBusy && pendingTtsResume.value) {
        void resumeParkedTts()
      }
    },
    onChapterProgress: (progress) => {
      chapterTranslateProgress.value = progress
    },
    onSwitchedToAi: () => {
      showSwitchedToAi()
    },
    onPrefsChange: (prefs) => {
      const modeChanged = fulltextDisplayMode.value !== prefs.translationDisplayMode
      const turningOn = prefs.enabled && !fulltextEnabled.value
      fulltextDisplayMode.value = prefs.translationDisplayMode
      if (modeChanged && prefs.translationDisplayMode === 'only-translation') {
        ttsInTranslation.value = true
      }
      if (
        shouldParkTtsWhenFulltextChanges({
          ttsActive: isTtsActive(),
          turningOn,
          translating: fulltextBusy.value || turningOn,
        })
      ) {
        void parkTtsForTranslation()
        void forceResearchIfOpen()
        return
      }
      if (modeChanged && (searcher.value || ttsVisible.value || tts.value?.visible)) {
        void syncSearchAndTtsAfterTranslationChange()
      }
    },
    onEnabledChange: (enabled) => {
      const wasEnabled = fulltextEnabled.value
      fulltextEnabled.value = enabled
      if (wasEnabled === enabled) {
        return
      }
      if (enabled) {
        void parkTtsForTranslation()
        void forceResearchIfOpen()
        return
      }
      hideAiSwitchedHint()
      chapterTranslateProgress.value = null
      ttsInTranslation.value = false
      void syncSearchAndTtsAfterTranslationChange()
    },
    onTranslateStart: onFulltextTranslateStart,
    onDocTranslated: (docUrl) => {
      void resumeTtsAfterChapter(docUrl)
    },
  })
  fulltextController.value = markRaw(controller)
  fulltextReader = reader
  return controller
}

const ensureFulltextController = async (reader: Reader) => {
  if (!canCreateTextTranslator(reader)) {
    await disposeFulltext()
    return null
  }
  if (fulltextController.value && fulltextReader === reader) {
    return fulltextController.value
  }
  await disposeFulltext()
  fulltextGeneration += 1
  return await createFulltextController(reader)
}

const prepareFulltextForLoad = async (reader: Reader) => {
  const controller = await ensureFulltextController(reader)
  await controller?.prepareDocumentPreprocess()
}

const attachFulltext = async (reader: Reader) => {
  const controller = await ensureFulltextController(reader)
  if (!controller) {
    return
  }
  await controller.initialize()
}

const attachMarker = async (reader: Reader) => {
  await disposeMarker()
  const renderer = reader.getRenderer()
  if (!renderer) {
    return
  }
  const chromeHandle = readerChrome ?? ensureReaderChrome(reader)
  const created = chromeHandle ? await chromeHandle.attachMarker(reader) : null
  if (!created) {
    return
  }
  marker.value = markRaw(created)
}

const attachTranslateMarker = async (reader: Reader) => {
  await disposeTranslateMarker()
  const renderer = reader.getRenderer()
  if (!renderer) {
    return
  }
  const chromeHandle = readerChrome ?? ensureReaderChrome(reader)
  const created = chromeHandle ? await chromeHandle.attachTranslateMarker(reader) : null
  if (!created) {
    return
  }
  translateMarker.value = markRaw(created)
}

let progressRequest = 0

const refreshProgress = async (reader: Reader) => {
  const request = ++progressRequest
  const isCurrent = () =>
    request === progressRequest && !reader.disposed && !!reader.context && !!reader.getRenderer()
  try {
    if (!reader.getRenderer() || !isCurrent()) {
      return
    }
    const snapshot = await (formatChrome.value?.readProgress(reader, t) ?? Promise.resolve(emptyProgress()))
    if (!isCurrent()) {
      return
    }
    chrome.pagesText.value = snapshot.pagesText
    chrome.pageCountText.value = snapshot.pageCountText
    chrome.progressText.value = snapshot.progressText
    chrome.chapterTitle.value = snapshot.chapterTitle
    chrome.chapterTranslatedTitle.value = snapshot.chapterTranslatedTitle
    scrubPercent.value = snapshot.scrubPercent
    scrubChapterLabel.value = snapshot.scrubChapterLabel
    await refreshBookmark(reader)
  } catch {
    // The reader or renderer was torn down while progress was resolving.
  }
}

type TocNavigator = {
  gotoNavPoint: (navPoint: NavPoint) => Promise<void>
  gotoNextNavPointOrFile: () => Promise<void>
  gotoPreviousNavPointOrFile: () => Promise<void>
}

const readTocNavigator = (reader: Reader): TocNavigator | undefined => {
  const renderer = reader.getRenderer() as { navPointNavigator?: TocNavigator } | undefined
  return renderer?.navPointNavigator
}

const seekProgress = async (percent: number) => {
  const reader = props.reader
  if (!reader) {
    return
  }
  await reader.gotoPercentage(percent / 100)
  await refreshProgress(reader)
}

const gotoChapter = async (direction: 'previous' | 'next') => {
  const reader = props.reader
  const navigator = reader ? readTocNavigator(reader) : undefined
  if (!reader || !navigator) {
    return
  }
  if (direction === 'previous') {
    await navigator.gotoPreviousNavPointOrFile()
  }
  else {
    await navigator.gotoNextNavPointOrFile()
  }
  await refreshProgress(reader)
}

const onTocGoto = async (navPoint: NavPoint) => {
  const navigator = props.reader ? readTocNavigator(props.reader) : undefined
  if (!navigator) {
    return
  }
  await navigator.gotoNavPoint(navPoint)
}

const refreshBookmark = async (reader: Reader) => {
  const current = getMarker()
  if (!current) {
    chrome.isBookmarked.value = false
    return
  }
  void reader
  chrome.isBookmarked.value = await current.isBookmarked()
}

const bindReader = (reader: Reader) => {
  unbindClick?.()
  unbindInput?.()
  unbindReader?.()
  if (!reader.events) {
    return
  }
  const onProgress = () => {
    void refreshProgress(reader)
  }
  const onPageChange = (options?: PageChangeOptions) => {
    void refreshProgress(reader)
    if (
      options?.extra?.trigger === 'user' &&
      !chrome.showProgress.value &&
      !chrome.showSettings.value &&
      !chrome.showFormat.value &&
      !chrome.showZoom.value
    ) {
      closeFloatMenus()
    }
  }
  const onRenderered = () => {
    void attachAndBind(reader)
  }
  const onTocTranslateChange = () => {
    void refreshProgress(reader)
  }
  props.openSession?.setPrepare(prepareFulltextForLoad)
  reader.events.on(EventNames.ProgressChange, onProgress)
  reader.events.on(EventNames.PageChange, onPageChange)
  reader.events.on(EventNames.RendererLoad, onRenderered)
  reader.events.on(EventNames.ReaderCleared, onReaderReset)
  reader.events.on(EventNames.ReaderDisposed, onReaderReset)
  reader.events.on(FULLTEXT_TOC_TRANSLATE_CHANGE, onTocTranslateChange)
  const unbindAskAi = hasHostContext()
    ? getHostContext().services.askAiImage.bind(reader, (draft) => {
        openAi(draft)
      })
    : undefined
  unbindReader = () => {
    props.openSession?.setPrepare(null)
    unbindAskAi?.()
    reader.events.off(EventNames.ProgressChange, onProgress)
    reader.events.off(EventNames.PageChange, onPageChange)
    reader.events.off(EventNames.RendererLoad, onRenderered)
    reader.events.off(EventNames.ReaderCleared, onReaderReset)
    reader.events.off(EventNames.ReaderDisposed, onReaderReset)
    reader.events.off(FULLTEXT_TOC_TRANSLATE_CHANGE, onTocTranslateChange)
  }
}

const onReaderReset = async () => {
  const generation = fulltextGeneration
  const controller = fulltextController.value
  if (controller) {
    fulltextController.value = null
    fulltextReader = null
    fulltextEnabled.value = false
    fulltextBusy.value = false
    showFulltextSettings.value = false
    fulltextGeneration += 1
  }
  await disposeMarker()
  await disposeTranslateMarker()
  await disposeSearcher()
  await disposeTtsProvider()
  if (controller) {
    await controller.dispose()
    return
  }
  await disposeFulltext(generation)
}

const attachAndBind = async (reader: Reader) => {
  unbindClick?.()
  unbindInput?.()
  closeFloatMenus()
  const host = hostEl.value
  if (host) {
    unbindClick = bindReaderClick({
      reader,
      getMarker,
      chrome,
      hostEl: host,
      format: formatChrome.value?.createClickFormat(reader),
    })
  }
  unbindInput = formatChrome.value?.bindInput(reader)
  try {
    await attachMarker(reader)
  } catch {
    marker.value = null
  }
  try {
    await attachTranslateMarker(reader)
  } catch {
    translateMarker.value = null
  }
  await attachFulltext(reader)
  await attachSearcher(reader)
  try {
    await attachTts(reader)
  } catch {
    tts.value = null
    ttsTextProvider.value = null
  }
  flipButtons.refreshEnabled()
  await refreshProgress(reader)
  if (fulltextEnabled.value) {
    await refreshProgress(reader)
  }
  syncTabSimpleId(reader)
}

const closeExclusiveCompactPanels = (keep?: 'toc' | 'marks' | 'settings' | 'format' | 'progress' | 'zoom') => {
  if (keep !== 'toc') {
    chrome.showToc.value = false
  }
  if (keep !== 'marks') {
    chrome.showMarks.value = false
  }
  if (keep !== 'settings') {
    chrome.showSettings.value = false
  }
  if (keep !== 'format') {
    chrome.showFormat.value = false
  }
  if (keep !== 'progress') {
    chrome.showProgress.value = false
  }
  if (keep !== 'zoom') {
    chrome.showZoom.value = false
  }
  showFulltextSettings.value = false
  showTtsSettings.value = false
}

const toggleToc = () => {
  const nextOpen = !chrome.showToc.value
  if (nextOpen) {
    if (chrome.isCompact.value) {
      closeExclusiveCompactPanels('toc')
    } else {
      chrome.showSettings.value = false
      closeFloatMenus()
    }
  }
  chrome.showToc.value = nextOpen
}

const toggleMarks = () => {
  const nextOpen = !chrome.showMarks.value
  if (nextOpen) {
    if (chrome.isCompact.value) {
      closeExclusiveCompactPanels('marks')
    } else {
      chrome.showSettings.value = false
      closeFloatMenus()
    }
  }
  chrome.showMarks.value = nextOpen
}

const toggleProgress = () => {
  const nextOpen = !chrome.showProgress.value
  if (nextOpen) {
    closeExclusiveCompactPanels('progress')
  }
  chrome.showProgress.value = nextOpen
}

const toggleZoom = () => {
  const nextOpen = !chrome.showZoom.value
  if (nextOpen) {
    closeExclusiveCompactPanels('zoom')
  }
  chrome.showZoom.value = nextOpen
}

const closeToc = () => {
  chrome.showToc.value = false
}

const closeMarks = () => {
  chrome.showMarks.value = false
}

const closeFloatingMarks = () => {
  if (chrome.isCompact.value || fixedRightContainer.value || !chrome.showMarks.value) {
    return
  }
  chrome.showMarks.value = false
}

const toggleLeftFixed = () => {
  void settings.patchReader(getHostContext().settings, { fixedLeftContainer: !fixedLeftContainer.value })
}

const toggleRightFixed = () => {
  void settings.patchReader(getHostContext().settings, { fixedRightContainer: !fixedRightContainer.value })
}

const onShowBottomBarChange = (value: boolean) => {
  void settings.patchReader(getHostContext().settings, { showBottomBar: value })
}

const isUnfixedDesktopPanelOpen = () =>
  !chrome.isCompact.value &&
  ((chrome.showToc.value && !fixedLeftContainer.value) ||
    (chrome.showMarks.value && !fixedRightContainer.value))

const closeUnfixedDesktopPanels = () => {
  if (!fixedLeftContainer.value) {
    closeToc()
  }
  if (!fixedRightContainer.value) {
    closeMarks()
  }
}

bindReaderDismissMask(isUnfixedDesktopPanelOpen, closeUnfixedDesktopPanels)

useDismissOnOutside({
  isOpen: isUnfixedDesktopPanelOpen,
  getRoots: () => {
    const readerRoot =
      hostEl.value?.closest<HTMLElement>('[data-reader-theme]') ?? hostEl.value
    return [
      leftPanelEl.value,
      rightPanelEl.value,
      ...Array.from(
        readerRoot?.querySelectorAll<HTMLElement>(
          '[data-id="toggle-toc"], [data-id="toggle-marks"], [data-reader-overlay]',
        ) ?? [],
      ),
      ...Array.from(document.querySelectorAll<HTMLElement>('[data-reader-overlay]')),
    ]
  },
  onDismiss: closeUnfixedDesktopPanels,
})

const openTranslateList = () => {
  if (chrome.isCompact.value) {
    closeExclusiveCompactPanels('marks')
  } else {
    chrome.showSettings.value = false
    closeFloatMenus()
    chrome.showToc.value = false
  }
  marksTab.value = 'translates'
  marksTabRevision.value += 1
  chrome.showMarks.value = true
}

const openNotesOverlay = (mark: Mark, mode: 'add' | 'list' | 'edit' = 'list') => {
  notesOverlayExpanded.value = false
  notesOverlayMarkId.value = mark.markId
  notesOverlayMode.value = mode
  closeFloatingMarks()
}

const openNotesFromSelection = (markId: string) => {
  notesOverlayExpanded.value = false
  notesOverlayMarkId.value = markId
  notesOverlayMode.value = 'edit'
  closeFloatingMarks()
}

const closeNotesOverlay = () => {
  notesOverlayMarkId.value = ''
  notesOverlayExpanded.value = false
}

const openAi = (draft?: AiDraft) => {
  if (chrome.isCompact.value) {
    closeExclusiveCompactPanels()
    closeFloatMenus()
  }
  workspace.openAi(draft)
}

const translatorDeps = computed(() => toAiTranslatorDeps(getHostContext()))

const shareComment = (input: ShareCommentRequest) => {
  const deps = translatorDeps.value
  return generateShareComment(
    {
      httpClient: deps.httpClient,
      storage: deps.storage,
      events: deps.events,
      llm: deps.llm as ShareCommentDeps['llm'],
      modelProvider: deps.modelProvider as ShareCommentDeps['modelProvider'],
      getReplyLanguage: () =>
        loadAiReplyLanguage({
          httpClient: deps.httpClient,
          storage: deps.storage,
          locale: deps.locale,
        }),
    },
    input,
  )
}

const shareOpen = ref(false)
const shareDraft = ref<ShareCardDraft | null>(null)

const openListShare = async (request: AnnotationShareRequest) => {
  const sourceText = request.sourceText.trim()
  const imageUrl = await resolveShareImage(hasHostContext() ? getHostContext().fileVisitor : undefined, request.image)
  if (!sourceText && !imageUrl) {
    props.reader?.notifier?.info(t('reader.noTextToShare', 'There is no text to share.'))
    return
  }
  if (chrome.isCompact.value) {
    closeExclusiveCompactPanels()
    closeFloatMenus()
  }
  await nextTick()
  const resultText = request.resultText.trim()
  shareDraft.value = {
    sourceText,
    bookTitle: props.reader?.context?.getTitle?.()?.trim() || '',
    resultKind: resultText ? request.resultKind : null,
    resultText,
    comment: request.comment?.trim() ?? '',
    imageUrl,
  }
  shareOpen.value = true
}

const onShareNotify = (payload: { level: 'success' | 'error'; message: string }) => {
  props.reader?.notifier?.[payload.level](payload.message)
}

const showAiCitationReturn = computed(
  () => workspace.aiCitationReturn && !workspace.showAi && isActiveSurface.value && !isEmpty.value,
)
const aiReturnCapsuleLifted = computed(
  () => chrome.isCompact.value && chrome.showFloatMenus.value,
)
const resumeAiCitation = () => {
  workspace.openAi()
}
const discardAiCitation = () => {
  workspace.discardAiCitationReturn()
}

const toggleAi = () => {
  if (workspace.showAi) {
    workspace.closeAi()
    return
  }
  openAi()
}

const openModelSettings = () => {
  workspace.openAiModelSettings()
}

const openLanguageSettings = () => {
  workspace.openAiLanguageSettings()
}

const openExplainAccessChoice = () => {
  workspace.openAiAccessChoice(undefined, () => getHostContext().services.userSession.isLoggedIn())
}

const openExplainQuotaChoice = () => {
  workspace.openAiAccessChoice({ mode: 'quota' }, () => getHostContext().services.userSession.isLoggedIn())
}

const syncTabSimpleId = (reader: Reader | null) => {
  if (!props.tabId || !reader) {
    return
  }
  const simpleId = getReaderRelatedId(reader)
  if (!simpleId) {
    return
  }
  const tab = workspace.tabs[props.tabId]
  const title = resolveOpenedTabTitle({
    metadataTitle: reader.context?.metadata?.title,
    tabTitle: tab?.title,
    fileName: reader.context?.metadata?.fileName,
  })
  workspace.updateTab(props.tabId, {
    ...(title && title !== tab?.title ? { title } : {}),
    payload: { ...tab?.payload, simpleId },
  })
}

const onTocNavigate = () => {
  if (chrome.isCompact.value) {
    closeFloatMenus()
  }
}

const onMarksNavigate = () => {
  if (chrome.isCompact.value) {
    closeFloatMenus()
  }
}

const toggleSettings = () => {
  const nextOpen = !chrome.showSettings.value
  if (nextOpen && chrome.isCompact.value) {
    closeExclusiveCompactPanels('settings')
  }
  chrome.showSettings.value = nextOpen
}

const formatAllSettings = ref(false)
const formatSettingsNested = ref(false)

const closeFormatAllSettings = () => {
  formatAllSettings.value = false
  formatSettingsNested.value = false
}

const openFormatAllSettings = () => {
  formatSettingsNested.value = false
  formatAllSettings.value = true
}

const toggleFormat = () => {
  const nextOpen = !chrome.showFormat.value
  if (nextOpen && chrome.isCompact.value) {
    closeExclusiveCompactPanels('format')
  }
  chrome.showFormat.value = nextOpen
}

const toggleSearch = () => {
  searchOpen.value = !searchOpen.value
}

useHistoryLayer(
  () => chrome.isCompact.value && chrome.showFloatMenus.value,
  closeFloatMenus,
)
useHistoryLayer(
  () => chrome.isCompact.value && chrome.showToc.value,
  () => {
    chrome.showToc.value = false
  },
)
useHistoryLayer(
  () => chrome.isCompact.value && chrome.showMarks.value,
  () => {
    chrome.showMarks.value = false
  },
)
useHistoryLayer(
  () => chrome.isCompact.value && chrome.showProgress.value,
  () => {
    chrome.showProgress.value = false
  },
)
useHistoryLayer(
  () => chrome.isCompact.value && chrome.showZoom.value,
  () => {
    chrome.showZoom.value = false
  },
)
useHistoryLayer(
  () => chrome.isCompact.value && showTtsSettings.value,
  () => {
    showTtsSettings.value = false
  },
)
useHistoryLayer(
  () => chrome.isCompact.value && showFulltextSettings.value,
  () => {
    showFulltextSettings.value = false
  },
)
useHistoryLayer(
  () => chrome.showSettings.value,
  () => {
    chrome.showSettings.value = false
  },
)
useHistoryLayer(
  () => chrome.isCompact.value && chrome.showFormat.value,
  () => {
    closeFormatAllSettings()
    chrome.showFormat.value = false
  },
)
useHistoryLayer(formatAllSettings, closeFormatAllSettings)
useHistoryLayer(
  () => searchOpen.value,
  () => {
    searchOpen.value = false
  },
)
useHistoryLayer(
  () => Boolean(notesOverlayMarkId.value),
  () => {
    notesOverlayMarkId.value = ''
  },
)

const toggleBookmark = async () => {
  const reader = props.reader
  const current = getMarker()
  if (!reader || !current) {
    return
  }
  const result = await current.toggleBookmark()
  if (result === 'removed') {
    chrome.isBookmarked.value = false
    reader.notifier.success(t('reader.bookmarkRemoved', 'Bookmark removed'))
    return
  }
  if (result === 'added') {
    chrome.isBookmarked.value = true
    reader.notifier.success(t('reader.bookmarkAdded', 'Added to bookmarks'))
  }
}

const flip = async (direction: 'previous' | 'next') => {
  const renderer = props.reader?.getRenderer() as {
    pagingNavigator?: {
      gotoPreviousPage: (options: { trigger: string; triggerType: string }) => Promise<void>
      gotoNextPage: (options: { trigger: string; triggerType: string }) => Promise<void>
    }
  } | undefined
  const navigator = renderer?.pagingNavigator
  if (!navigator) {
    return
  }
  if (direction === 'previous') {
    await navigator.gotoPreviousPage({ trigger: 'user', triggerType: 'mouse' })
    return
  }
  await navigator.gotoNextPage({ trigger: 'user', triggerType: 'mouse' })
}

watch(
  () => chrome.isCompact.value,
  (compact) => {
    if (!compact) {
      closeFloatMenus()
      chrome.searchQuickNavigator.value = false
      showFulltextSettings.value = false
      showTtsSettings.value = false
    }
  },
)

watch(isReady, (ready) => {
  if (!ready) {
    closeFloatMenus()
    chrome.showSettings.value = false
    chrome.showFormat.value = false
    searchOpen.value = false
  }
})

watch(supportsReadingFormat, (supported) => {
  if (!supported) {
    chrome.showFormat.value = false
  }
})

watch(formatChrome, (next) => {
  const reader = props.reader
  if (!reader || !next || !reader.getRenderer()) {
    return
  }
  unbindClick?.()
  unbindInput?.()
  const host = hostEl.value
  if (host) {
    unbindClick = bindReaderClick({
      reader,
      getMarker,
      chrome,
      hostEl: host,
      format: next.createClickFormat(reader),
    })
  }
  unbindInput = next.bindInput(reader)
  flipButtons.refreshEnabled()
  void refreshProgress(reader)
})

watch(searchOpen, (open) => {
  if (open) {
    closeFloatMenus()
    chrome.showSettings.value = false
    return
  }
  chrome.searchQuickNavigator.value = false
})

const bindTtsShortcuts = (reader: Reader | null) => {
  ttsShortcuts?.unmount()
  ttsShortcuts = undefined
  if (!reader?.events) {
    return
  }
  ttsShortcuts = new TtsShortcutController(reader, {
    onSpace: () => {
      void toggleTtsBySpace()
    },
  })
  ttsShortcuts.mount()
}

watch(
  () => props.reader,
  async (reader) => {
    unbindClick?.()
    unbindInput?.()
    unbindReader?.()
    bindTtsShortcuts(reader)
    if (reader) {
      ensureReaderChrome(reader)
      bindReader(reader)
    }
    await disposeMarker()
    await disposeTranslateMarker()
    await disposeSearcher()
    await disposeTtsProvider()
    if (fulltextReader && fulltextReader !== reader) {
      await disposeFulltext()
    }
    if (!reader) {
      await disposeFulltext()
      return
    }
    if (typeof reader.getRenderer === 'function' && reader.getRenderer()) {
      await attachAndBind(reader)
    }
  },
  { immediate: true },
)

let resizeObserver: ResizeObserver | undefined

const revealSpeakingTab = async (owner: { columnId: string; tabId: string }) => {
  const column = workspace.columns.find((item) => item.id === owner.columnId)
  if (!column?.tabIds.includes(owner.tabId)) {
    return
  }
  if (workspace.activeColumnId === owner.columnId && column.activeTabId === owner.tabId) {
    return
  }
  workspace.setActiveTab(owner.columnId, owner.tabId)
  workspace.showWorkspace()
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => {
      requestAnimationFrame(() => resolve())
    })
  })
}

onMounted(() => {
  setTtsRevealHandler(revealSpeakingTab)
  chrome.measureHost()
  if (hostEl.value && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => chrome.measureHost())
    resizeObserver.observe(hostEl.value)
  }
  window.addEventListener('resize', chrome.measureHost)
})

watch(
  () => chrome.chapterTitle.value,
  () => hideAiSwitchedHint(),
)

onBeforeUnmount(async () => {
  setTtsRevealHandler(null)
  hideAiSwitchedHint()
  cancelExtractProgress()
  resizeObserver?.disconnect()
  window.removeEventListener('resize', chrome.measureHost)
  unbindClick?.()
  unbindInput?.()
  unbindReader?.()
  ttsShortcuts?.unmount()
  ttsShortcuts = undefined
  await disposeMarker()
  await disposeTranslateMarker()
  await disposeSearcher()
  const shouldResetTts = ownsActiveTts()
  await disposeTtsProvider()
  if (shouldResetTts) {
    await (readerChrome?.resetTts() ?? getHostContext().services.tts.reset())
  }
})
</script>

<template>
  <div
    ref="hostEl"
    class="relative flex h-full w-full flex-col overflow-hidden"
    :class="[{ 'is-resizing': chrome.isResizing.value },{'bg-[var(--reader-background,var(--background))]': !props.isReady}]"
    data-id="reader-chrome"
  >
    <div
      v-if="isEmpty"
      class="relative z-30 flex h-[var(--chrome-top-safe)] w-full shrink-0 items-center gap-1 border-b bg-background/95 pt-safe-t" v-bind="dragAttrs"
      :dir="captionHostDir"
      :style="{
        paddingLeft: 'calc(0.5rem + var(--safe-l))',
        paddingRight: 'calc(0.5rem + var(--safe-r))',
      }"
      data-id="empty-tab-header"
      @dblclick="onCaptionDoubleClick"
    >
      <AppWindowCaptionInset :visible="isCaptionColumn" />
      <div class="flex min-w-0 flex-1 items-center gap-1" :dir="uiTextDir">
      <div class="flex items-center gap-1" v-bind="noDragAttrs">
        <Button
          v-if="columnId"
          size="icon-sm"
          :variant="isSidebarOpen ? 'secondary' : 'ghost'"
          type="button"
          data-id="toggle-sidebar"
          :title="isSidebarOpen ? t('tabs.hideSidebar', 'Hide sidebar') : t('tabs.showSidebar', 'Show sidebar')"
          :aria-expanded="isSidebarOpen"
          @click="toggleSidebar"
        >
          <SidebarToggleIcon :is-expanded="isSidebarOpen" />
        </Button>
      </div>
      <div class="min-w-0 flex-1 truncate px-2 text-center text-sm text-foreground">
        {{ t('tabs.newTabTitle', 'New tab') }}
      </div>
      <div class="flex h-full items-center" v-bind="noDragAttrs">
        <Button
          size="icon-sm"
          variant="ghost"
          type="button"
          data-id="close-empty-tab"
          :title="t('reader.close', 'Close')"
          @click="emit('close')"
        >
          <X />
        </Button>
      </div>
      </div>
    </div>
    <AdaptiveReaderMenu
      v-if="!isEmpty && !chrome.isCompact.value"
      :translator-deps="translatorDeps"
      :is-compact="false"
      :visible="true"
      :is-ready="isReady"
      :title="chrome.chapterTitle.value"
      :translated-title="chrome.chapterTranslatedTitle.value"
      :is-bookmarked="chrome.isBookmarked.value"
      :is-sidebar-open="isSidebarOpen"
      :is-caption-column="isCaptionColumn"
      :show-toc="chrome.showToc.value"
      :show-marks="chrome.showMarks.value"
      :show-ai="workspace.showAi"
      :show-settings="chrome.showSettings.value"
      :show-format="chrome.showFormat.value"
      :show-progress="chrome.showProgress.value"
      :show-zoom="chrome.showZoom.value"
      :show-bottom-bar="showBottomBar"
      :show-search="searchOpen"
      :can-search="!!searcher"
      :text-direction="chromeTextDir"
      :supports-reading-format="supportsReadingFormat"
      :supports-zoom="formatChrome?.supportsZoom"
      :tts="tts"
      :can-tts="!!ttsTextProvider"
      :tts-active="ttsVisible"
      :tts-loading="ttsLoading"
      :can-fulltext="!!fulltextController?.canUse"
      :fulltext-enabled="fulltextEnabled"
      :fulltext-display-mode="fulltextDisplayMode"
      :fulltext-busy="fulltextBusy"
      :fulltext-controller="fulltextController"
      :tts-in-translation="ttsInTranslation"
      :fulltext-settings-request="fulltextSettingsRequest"
      :can-add-to-shelf="canAddOpenedBookToShelf"
      @sidebar="toggleSidebar"
      @toc="toggleToc"
      @marks="toggleMarks"
      @ai="toggleAi"
      @bookmark="toggleBookmark"
      @settings="toggleSettings"
      @format="toggleFormat"
      @progress="toggleProgress"
      @zoom="toggleZoom"
      @find="toggleSearch"
      @add-to-shelf="onAddOpenedBookToShelf"
      @tts="() => startTts()"
      @tts-close="closeTts"
      @fulltext-settings="openFulltextSettings"
      @close="emit('close')"
      @update:show-bottom-bar="onShowBottomBarChange"
      @update:tts-in-translation="onTtsInTranslationChange"
    >
      <template #search>
        <SearchBar
          v-if="reader && searcher"
          ref="desktopSearchBar"
          :reader="reader"
          :searcher="searcher"
          :open="searchOpen"
          :is-compact="false"
          :can-fulltext="!!fulltextController?.canUse"
          :fulltext-enabled="fulltextEnabled"
          :fulltext-display-mode="fulltextDisplayMode"
          :search-in-translation="searchInTranslation"
          :t="t"
          @update:open="searchOpen = $event"
          @update:quick-navigator="chrome.searchQuickNavigator.value = $event"
          @update:search-in-translation="searchInTranslation = $event"
        />
      </template>
      <template #tools>
        <component
          :is="formatChrome?.tools"
          v-if="formatChrome?.tools"
          :reader="reader"
        />
      </template>
      <template #settings>
        <ReaderSettingsPanel
          :reader="reader"
          :is-compact="false"
          :format-panel="formatChrome?.settings"
          :font-loader="getHostContext().fontLoader"
          :show-bottom-bar="showBottomBar"
          @update:show-bottom-bar="onShowBottomBarChange"
        />
      </template>
    </AdaptiveReaderMenu>
    <div
      ref="layoutRowEl"
      class="relative flex min-h-0 min-w-0 flex-1 overflow-hidden"
      :dir="bookTextDir"
    >
      <div
        v-if="showDesktopToc && isLeftFixed"
        ref="leftPanelEl"
        class="flex h-full min-h-0 shrink-0 flex-col"
        :style="dockedLeftStyle"
      >
        <TocPanel
          :reader="reader"
          :show-thumbnails="formatChrome?.showThumbnails"
          :text-direction="bookTextDir"
          :fixed="true"
          :show-pin="showPinButtons"
          :fulltext-enabled="fulltextEnabled"
          :fulltext-display-mode="fulltextDisplayMode"
          @goto="onTocGoto"
          @navigate="onTocNavigate"
          @close="closeToc"
          @toggle-fixed="toggleLeftFixed"
        >
          <template #thumbnails="{ active }">
            <component
              :is="formatChrome?.thumbnails"
              v-if="formatChrome?.thumbnails"
              class="h-full min-h-0"
              :reader="reader"
              :active="active"
              @navigate="onTocNavigate"
            />
          </template>
        </TocPanel>
      </div>
      <PanelResizer
        v-if="showDesktopToc && isLeftFixed"
        @pointerdown="beginResize('start', $event)"
      />

      <div
        ref="contentHostEl"
        class="relative grid min-h-0 min-w-0 flex-1 grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] overflow-hidden"
      >
        <TitleBar
          v-if="!isEmpty && chrome.isCompact.value"
          class="z-20 col-start-1 row-start-1 bg-background"
          :reserve-caption="isCaptionColumn"
          :class="isReady ? '' : 'invisible'"
          :title="chrome.chapterTitle.value"
          :translated-title="chrome.chapterTranslatedTitle.value"
          :fulltext-enabled="fulltextEnabled"
          :display-mode="fulltextDisplayMode"
          :is-translating="fulltextBusy"
        />
        <div class="relative col-start-1 row-start-2 min-h-0 min-w-0 overflow-hidden">
        <div
          class="absolute inset-0 z-0 h-full w-full overflow-hidden"
          :class="isEmpty ? 'invisible' : ''"
        >
          <slot />
        </div>
        <div
          v-if="!isEmpty && showLaterTranslateHint"
          class="pointer-events-none absolute left-1/2 z-20 w-max max-w-[calc(100%-1.5rem)] -translate-x-1/2 whitespace-nowrap rounded-full border bg-background px-3 py-1 text-xs text-foreground shadow-md"
          :style="{ bottom: `${laterHintBottomPx}px` }"
          data-id="fulltext-later-hint"
        >
          {{ laterHintText }}
        </div>
        <div
          v-if="!isEmpty && showAiSwitchedHint"
          class="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2 rounded-full border bg-background px-3 py-1 text-xs text-foreground shadow-md"
          data-id="fulltext-ai-switched-hint"
        >
          {{ t('reader.fulltextSwitchedToAi', 'Switched to AI translation') }}
        </div>
        <EmptyTabView
          v-if="isEmpty"
          class="absolute inset-0 z-10"
          @open-file="emit('openFile', $event)"
          @open-from-shelf="workspace.showBookshelf()"
        />
        <TtsExtractLayer
          v-if="ttsExtracting&&ttsExtracting.index<ttsExtracting.total-1"
          :total="ttsExtracting.total"
          :index="ttsExtracting.index"
          :text="ttsExtracting.text"
        />
        <FlipPageButtons
          v-if="!isEmpty"
          :show-previous="flipButtons.showPrevious.value"
          :show-next="flipButtons.showNext.value"
          :can-previous="flipButtons.canPrevious.value"
          :can-next="flipButtons.canNext.value"
          :rtl="flipButtons.isRtl.value"
          @previous="flip('previous')"
          @next="flip('next')"
        />
        <component
          :is="formatChrome?.overlay"
          v-if="reader && hostEl && formatChrome?.overlay"
          :reader="reader"
          :host-el="hostEl"
        />
        <MarkToolbar
          v-if="reader && marker && hostEl"
          :translator-deps="translatorDeps"
          :tts-service="getHostContext().services.tts"
          :owner="getHostContext().owner"
          :reader="reader"
          :get-marker="getMarker"
          :get-translate-marker="getTranslateMarker"
          :get-translation-hint="getTranslationHint"
          :get-tts-text-scope="getTtsTextScope"
          :host-el="hostEl"
          @open-translates="openTranslateList"
          @open-note="openNotesFromSelection"
          @open-ai="openAi"
          @open-model-settings="openModelSettings"
          @open-language-settings="openLanguageSettings"
          @speak-from-here="(location?: SpeechLocation) => startTts(location)"
          @need-ai-access="openExplainAccessChoice"
          @explain-quota-exhausted="openExplainQuotaChoice"
        />
        <button
          v-if="readerDismissMaskActive"
          type="button"
          class="absolute inset-0 z-[22] cursor-default border-0 bg-transparent p-0 outline-none focus-visible:outline-none"
          data-id="reader-dismiss-mask"
          :aria-label="t('reader.close', 'Close')"
          @pointerdown="onDismissMaskPointerDown"
          @pointerup="onDismissMaskPointerUp"
          @pointercancel="onDismissMaskPointerCancel"
          @click="onDismissMaskClick"
        />
        <AiCitationReturnCapsule
          v-if="showAiCitationReturn"
          :lifted="aiReturnCapsuleLifted"
          @return="resumeAiCitation"
          @discard="discardAiCitation"
        />
        </div>
        <BottomBar
          v-if="!isEmpty && showBottomBar"
          class="z-20 col-start-1 row-start-3 bg-background"
          :class="{ invisible: !isReady || chrome.searchQuickNavigator.value }"
          :aria-hidden="chrome.searchQuickNavigator.value || undefined"
          :progress-text="chrome.progressText.value"
          :pages-text="chrome.pagesText.value"
          :page-count-text="chrome.pageCountText.value"
        />
        <div
          v-if="reader && searcher && chrome.isCompact.value"
          class="pointer-events-none absolute inset-x-0 top-0 z-40 col-span-full row-span-full"
          :style="{ bottom: showBottomBar ? `calc(${FOOTER_BAR_PX}px + var(--safe-b))` : '0' }"
        >
          <SearchBar
            ref="compactSearchBar"
            :reader="reader"
            :searcher="searcher"
            :open="searchOpen"
            :is-compact="true"
            :can-fulltext="!!fulltextController?.canUse"
            :fulltext-enabled="fulltextEnabled"
            :fulltext-display-mode="fulltextDisplayMode"
            :search-in-translation="searchInTranslation"
            :quick-nav-target="contentHostEl"
            :t="t"
            @update:open="searchOpen = $event"
            @update:quick-navigator="chrome.searchQuickNavigator.value = $event"
            @update:search-in-translation="searchInTranslation = $event"
          />
        </div>
        <BottomSheet
          v-if="chrome.isCompact.value && chrome.showToc.value"
          inline
          fill
          max-height="75%"
          :bottom-offset="compactSheetBottomOffset"
          overlay-class="z-40 pointer-events-none"
          overlay-id="reader-toc-sheet"
          backdrop-id="reader-toc-backdrop"
          panel-id="reader-toc-panel"
          panel-class="bg-card"
          :backdrop-aria-label="t('reader.toc', 'Contents')"
          @close="closeToc"
        >
          <TocPanel
            class="min-h-0 flex-1"
            :reader="reader"
            :show-thumbnails="formatChrome?.showThumbnails"
            :text-direction="bookTextDir"
            :show-pin="false"
            :fulltext-enabled="fulltextEnabled"
            :fulltext-display-mode="fulltextDisplayMode"
            @goto="onTocGoto"
            @navigate="onTocNavigate"
            @close="closeToc"
          >
            <template #thumbnails="{ active }">
              <component
                :is="formatChrome?.thumbnails"
                v-if="formatChrome?.thumbnails"
                class="h-full min-h-0"
                :reader="reader"
                :active="active"
                @navigate="onTocNavigate"
              />
            </template>
          </TocPanel>
        </BottomSheet>
        <BottomSheet
          v-if="chrome.isCompact.value && chrome.showMarks.value"
          inline
          fill
          max-height="75%"
          :bottom-offset="compactSheetBottomOffset"
          overlay-class="z-40 pointer-events-none"
          overlay-id="reader-marks-sheet"
          backdrop-id="reader-marks-backdrop"
          panel-id="reader-marks-panel"
          panel-class="bg-card"
          :backdrop-aria-label="t('reader.marks', 'Annotations')"
          @close="closeMarks"
        >
          <MarksPanel
            class="min-h-0 flex-1"
            :translator-deps="translatorDeps"
            :reader="reader"
            :marker="marker"
            :translate-marker="translateMarker"
            :tab="marksTab"
            :tab-revision="marksTabRevision"
            :show-pin="false"
            @close="closeMarks"
            @navigated="onMarksNavigate"
            @open-notes="openNotesOverlay"
            @update:tab="marksTab = $event"
          @share="openListShare"
          @ask-ai="openAi"
          />
        </BottomSheet>
        <BottomSheet
          v-if="chrome.isCompact.value && chrome.showSettings.value"
          inline
          max-height="75%"
          :bottom-offset="compactSheetBottomOffset"
          overlay-class="z-40 pointer-events-none"
          overlay-id="reader-settings-sheet"
          backdrop-id="reader-settings-backdrop"
          panel-id="reader-settings-panel"
          panel-class="bg-card"
          :backdrop-aria-label="t('reader.settings', 'Settings')"
          @close="chrome.showSettings.value = false"
        >
          <ReaderSettingsPanel
            :reader="reader"
            :is-compact="true"
            :format-panel="formatChrome?.settings"
            :font-loader="getHostContext().fontLoader"
            :show-bottom-bar="showBottomBar"
            @update:show-bottom-bar="onShowBottomBarChange"
          />
        </BottomSheet>
        <BottomSheet
          v-if="chrome.isCompact.value && chrome.showFormat.value"
          inline
          max-height="75%"
          :bottom-offset="compactSheetBottomOffset"
          overlay-class="z-40 pointer-events-none"
          overlay-id="reader-format-sheet"
          backdrop-id="reader-format-backdrop"
          panel-id="reader-format-panel"
          panel-class="bg-card"
          :backdrop-aria-label="formatAllSettings ? t('reader.allSettings', 'All settings') : t('reader.readingFormat', 'Reading format')"
          @close="chrome.showFormat.value = false"
        >
          <template
            v-if="formatAllSettings && !formatSettingsNested"
            #header
          >
            <div class="flex items-center gap-2 px-2 pb-1 pt-1">
              <button
                class="inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-accent"
                type="button"
                data-no-sheet-drag
                :aria-label="t('reader.back', 'Back')"
                @click="closeFormatAllSettings"
              >
                <ChevronLeft class="size-4 rtl:-scale-x-100" />
              </button>
              <div class="min-w-0 flex-1 truncate px-1 text-sm font-medium">
                {{ t('reader.allSettings', 'All settings') }}
              </div>
            </div>
          </template>
          <ReaderSettingsPanel
            v-if="formatAllSettings"
            :reader="reader"
            :is-compact="true"
            :format-panel="formatChrome?.settings"
            :font-loader="getHostContext().fontLoader"
            :show-bottom-bar="showBottomBar"
            @update:show-bottom-bar="onShowBottomBarChange"
            @update:nested="formatSettingsNested = $event"
          />
          <component
            :is="formatChrome?.format"
            v-else-if="formatChrome?.format"
            :reader="reader"
            :font-loader="getHostContext().fontLoader"
            @open-all-settings="openFormatAllSettings"
          />
        </BottomSheet>
        <BottomSheet
          v-if="chrome.isCompact.value && showTtsSettings && tts"
          inline
          fill
          max-height="75%"
          overlay-class="z-50"
          overlay-id="reader-tts-sheet"
          backdrop-id="reader-tts-backdrop"
          panel-id="reader-tts-panel"
          panel-class="bg-card"
          :backdrop-aria-label="t('reader.close', 'Close')"
          @close="closeTtsSettings"
        >
          <TtsSettingsPanel
            class="min-h-0 flex-1"
            :translator-deps="translatorDeps"
            :tts="tts"
            :is-compact="true"
            :can-fulltext="!!fulltextController?.canUse"
            :fulltext-enabled="fulltextEnabled"
            :fulltext-display-mode="fulltextDisplayMode"
            :tts-in-translation="ttsInTranslation"
            @close="closeTts"
            @update:tts-in-translation="onTtsInTranslationChange"
          />
        </BottomSheet>
        <BottomSheet
          v-if="chrome.isCompact.value && showFulltextSettings && fulltextController"
          inline
          fill
          max-height="75%"
          overlay-class="z-50"
          overlay-id="reader-fulltext-sheet"
          backdrop-id="reader-fulltext-backdrop"
          panel-id="reader-fulltext-panel"
          panel-class="bg-card"
          :backdrop-aria-label="t('reader.close', 'Close')"
          @close="closeFulltextSettings"
        >
          <FulltextTranslateSettings
            class="min-h-0 flex-1"
            :controller="fulltextController"
            :is-compact="true"
            @confirmed="closeFulltextSettings"
            @closed-translate="closeFulltextSettings"
            @close="closeFulltextSettings"
          />
        </BottomSheet>
        <div
          v-if="showDesktopToc && !isLeftFixed"
          ref="leftPanelEl"
          :class="floatPanelClass"
          :style="floatLeftStyle"
        >
          <div :class="floatPanelInnerClass">
            <TocPanel
              class="min-h-0 flex-1"
              :reader="reader"
              :show-thumbnails="formatChrome?.showThumbnails"
              :text-direction="bookTextDir"
              :fixed="false"
              :show-pin="showPinButtons"
              :fulltext-enabled="fulltextEnabled"
              :fulltext-display-mode="fulltextDisplayMode"
              @goto="onTocGoto"
              @navigate="onTocNavigate"
              @close="closeToc"
              @toggle-fixed="toggleLeftFixed"
            >
              <template #thumbnails="{ active }">
                <component
                  :is="formatChrome?.thumbnails"
                  v-if="formatChrome?.thumbnails"
                  class="h-full min-h-0"
                  :reader="reader"
                  :active="active"
                  @navigate="onTocNavigate"
                />
              </template>
            </TocPanel>
          </div>
          <div
            class="absolute inset-y-0 -end-0.5 z-40 flex w-1 cursor-col-resize justify-center touch-none my-4 [@media(pointer:coarse)]:w-8 [@media(pointer:coarse)]:-end-4"
            @pointerdown="beginResize('start', $event)"
          >
            <PanelResizer class="pointer-events-none h-full" />
          </div>
        </div>
        <div
          v-if="showDesktopMarks && !isRightFixed"
          ref="rightPanelEl"
          :class="floatPanelClass"
          :style="floatRightStyle"
        >
          <div :class="floatPanelInnerClass">
            <MarksPanel
              class="min-h-0 flex-1"
              :translator-deps="translatorDeps"
              :reader="reader"
              :marker="marker"
              :translate-marker="translateMarker"
              :tab="marksTab"
              :tab-revision="marksTabRevision"
              :fixed="false"
              :show-pin="showPinButtons"
              @close="closeMarks"
              @navigated="onMarksNavigate"
              @toggle-fixed="toggleRightFixed"
              @open-notes="openNotesOverlay"
              @update:tab="marksTab = $event"
          @share="openListShare"
          @ask-ai="openAi"
            />
          </div>
          <div
            class="absolute inset-y-0 -start-1 z-40 flex w-2 cursor-col-resize justify-center touch-none my-4 [@media(pointer:coarse)]:w-8 [@media(pointer:coarse)]:-start-4"
            @pointerdown="beginResize('end', $event)"
          >
            <PanelResizer class="pointer-events-none h-full" />
          </div>
        </div>
        <AdaptiveReaderMenu
          v-if="!isEmpty && chrome.isCompact.value"
          :translator-deps="translatorDeps"
          :is-compact="true"
          :visible="chrome.showFloatMenus.value"
          :is-ready="isReady"
          :title="chrome.chapterTitle.value"
          :translated-title="chrome.chapterTranslatedTitle.value"
          :is-bookmarked="chrome.isBookmarked.value"
          :is-sidebar-open="isSidebarOpen"
          :is-caption-column="isCaptionColumn"
          :show-toc="chrome.showToc.value"
          :show-marks="chrome.showMarks.value"
          :show-ai="workspace.showAi"
          :show-settings="chrome.showSettings.value"
          :show-format="chrome.showFormat.value"
          :show-progress="chrome.showProgress.value"
          :show-zoom="chrome.showZoom.value"
          :show-bottom-bar="showBottomBar"
          :show-search="searchOpen"
          :can-search="!!searcher"
          :text-direction="chromeTextDir"
          :supports-reading-format="supportsReadingFormat"
          :supports-zoom="formatChrome?.supportsZoom"
          :tts="tts"
          :can-tts="!!ttsTextProvider"
          :tts-active="ttsVisible"
          :tts-loading="ttsLoading"
          :can-fulltext="!!fulltextController?.canUse"
          :fulltext-enabled="fulltextEnabled"
          :fulltext-display-mode="fulltextDisplayMode"
          :fulltext-busy="fulltextBusy"
          :fulltext-controller="fulltextController"
          :tts-in-translation="ttsInTranslation"
          :fulltext-settings-request="fulltextSettingsRequest"
          :can-add-to-shelf="canAddOpenedBookToShelf"
          @sidebar="toggleSidebar"
          @toc="toggleToc"
          @marks="toggleMarks"
          @ai="toggleAi"
          @bookmark="toggleBookmark"
          @settings="toggleSettings"
          @format="toggleFormat"
          @progress="toggleProgress"
          @zoom="toggleZoom"
          @find="toggleSearch"
          @add-to-shelf="onAddOpenedBookToShelf"
          @tts="() => startTts()"
          @tts-close="closeTts"
          @tts-settings="openTtsSettings"
          @fulltext-settings="openFulltextSettings"
          @close="emit('close')"
          @update:show-bottom-bar="onShowBottomBarChange"
          @update:tts-in-translation="onTtsInTranslationChange"
        >
          <template #tools>
            <component
              :is="formatChrome?.tools"
              v-if="formatChrome?.tools"
              :reader="reader"
            />
          </template>
          <template #progress>
            <ProgressScrubber
              :percent="scrubPercent"
              :chapter-label="scrubChapterLabel"
              :text-direction="chromeTextDir"
              :dense="formatChrome?.supportsZoom === true"
              @seek="seekProgress"
              @chapter="gotoChapter"
            >
              <template
                v-if="formatChrome?.progressExtra"
                #extra
              >
                <component
                  :is="formatChrome.progressExtra"
                  :reader="reader"
                />
              </template>
            </ProgressScrubber>
          </template>
          <template
            v-if="formatChrome?.zoom"
            #zoom
          >
            <component
              :is="formatChrome.zoom"
              :reader="reader"
            />
          </template>
        </AdaptiveReaderMenu>
        <Transition name="pop-overlay">
        <div
          v-if="notesOverlayMarkId"
          class="absolute inset-0 z-50 flex items-center justify-center"
          :dir="bookTextDir"
          @click.self="closeNotesOverlay"
        >
          <div
            class="pop-backdrop absolute inset-0 bg-black/20"
            @click="closeNotesOverlay"
          />
          <div
            class="pop-scale pop-origin-center relative"
            :class="notesOverlayExpanded
              ? 'flex h-[calc((100%-var(--safe-t)-var(--safe-b))*0.9)] w-[min(768px,calc(100%-var(--safe-l)-var(--safe-r)))] flex-col'
              : 'w-[min(500px,90%)]'"
          >
            <MarkNotesPanel
              :key="`${shownNotesMarkId}:${shownNotesMode}`"
              :mark-id="shownNotesMarkId"
              :get-marker="getMarker"
              :start-mode="shownNotesMode"
              :expanded="notesOverlayExpanded"
              @saved="closeNotesOverlay"
              @toggle-expanded="notesOverlayExpanded = !notesOverlayExpanded"
            />
          </div>
        </div>
        </Transition>
      </div>

      <PanelResizer
        v-if="showDesktopMarks && isRightFixed"
        @pointerdown="beginResize('end', $event)"
      />
      <div
        v-if="showDesktopMarks && isRightFixed"
        ref="rightPanelEl"
        class="flex h-full min-h-0 shrink-0 flex-col"
        :style="dockedRightStyle"
      >
        <MarksPanel
          :translator-deps="translatorDeps"
          :reader="reader"
          :marker="marker"
          :translate-marker="translateMarker"
          :tab="marksTab"
          :tab-revision="marksTabRevision"
          :fixed="true"
          :show-pin="showPinButtons"
          @close="closeMarks"
          @navigated="onMarksNavigate"
          @toggle-fixed="toggleRightFixed"
          @open-notes="openNotesOverlay"
          @update:tab="marksTab = $event"
          @share="openListShare"
          @ask-ai="openAi"
        />
      </div>
    </div>
    <ShareCardEditor
      v-if="shareDraft"
      :open="shareOpen"
      :source-text="shareDraft.sourceText"
      :book-title="shareDraft.bookTitle"
      :result-kind="shareDraft.resultKind"
      :result-text="shareDraft.resultText"
      :initial-comment="shareDraft.comment"
      :image-url="shareDraft.imageUrl"
      :generate-comment="shareComment"
      @close="shareOpen = false"
      @open-model-settings="workspace.openAiModelSettings()"
      @open-language-settings="workspace.openAiLanguageSettings()"
      @notify="onShareNotify"
    />
  </div>
</template>
