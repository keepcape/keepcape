import { computed, ref, type Ref } from 'vue'
import { resolveIsTouchChrome, resolvePointerClass } from '@/composables/adaptiveChrome'
import { isTouchUi } from '../touchUi'

export type ReaderChromeState = ReturnType<typeof createReaderChromeState>

const WORKSPACE_COLUMN_SELECTOR = '[data-id="workspace-column"]'

const readChromeWidth = (hostEl: Ref<HTMLElement | null>) => {
  const host = hostEl.value
  const column = host?.closest(WORKSPACE_COLUMN_SELECTOR) as HTMLElement | null
  const fromColumn = column?.clientWidth ?? 0
  if (fromColumn > 0) {
    return fromColumn
  }
  const fromHost = host?.clientWidth ?? 0
  if (fromHost > 0) {
    return fromHost
  }
  if (typeof window !== 'undefined') {
    return window.innerWidth
  }
  return 0
}

export const createReaderChromeState = (hostEl: Ref<HTMLElement | null>) => {
  const showMoreSheet = ref(false)
  const showToc = ref(false)
  const showMarks = ref(false)
  const showSettings = ref(false)
  const showFormat = ref(false)
  const showProgress = ref(false)
  const showZoom = ref(false)
  const showFloatMenus = ref(false)
  const showSystemStatusBar = ref(false)
  const searchQuickNavigator = ref(false)
  const isResizing = ref(false)
  const hostWidth = ref(readChromeWidth(hostEl))
  const isCompactValue = ref(
    isTouchUi() && resolveIsTouchChrome(hostWidth.value, resolvePointerClass()),
  )
  const chapterTitle = ref('')
  const chapterTranslatedTitle = ref('')
  const progressText = ref('0%')
  const pagesText = ref('')
  const pageCountText = ref('')
  const isBookmarked = ref(false)
  const canHover = ref(
    typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(any-hover: hover)').matches,
  )

  const isCompact = computed(() => isCompactValue.value)

  const closeCompactPanels = () => {
    showToc.value = false
    showMarks.value = false
    showSettings.value = false
    showFormat.value = false
    showProgress.value = false
    showZoom.value = false
  }

  const setFloatMenus = (value: boolean) => {
    if (!isCompact.value) {
      showFloatMenus.value = false
      return
    }
    showFloatMenus.value = value
    showSystemStatusBar.value = value
    if (!value) {
      closeCompactPanels()
    }
  }

  const closeOverlays = () => {
    showMoreSheet.value = false
    setFloatMenus(false)
    closeCompactPanels()
  }

  const toggleSystemStatusBar = () => {
    showSystemStatusBar.value = !showSystemStatusBar.value
  }

  const toggleFloatMenus = () => {
    setFloatMenus(!showFloatMenus.value)
  }

  const measureHost = () => {
    hostWidth.value = readChromeWidth(hostEl)
    if (!isTouchUi()) {
      isCompactValue.value = false
      return
    }
    isCompactValue.value = resolveIsTouchChrome(
      hostWidth.value,
      resolvePointerClass(),
      isCompactValue.value,
    )
  }

  return {
    showMoreSheet,
    showToc,
    showMarks,
    showSettings,
    showFormat,
    showProgress,
    showZoom,
    showFloatMenus,
    showSystemStatusBar,
    searchQuickNavigator,
    isResizing,
    hostWidth,
    chapterTitle,
    chapterTranslatedTitle,
    progressText,
    pagesText,
    pageCountText,
    isBookmarked,
    canHover,
    isCompact,
    closeCompactPanels,
    closeOverlays,
    setFloatMenus,
    toggleFloatMenus,
    toggleSystemStatusBar,
    measureHost,
  }
}
