<script setup lang="ts">
import { getHostContext, hasHostContext } from '@/hostContext'
import {
  ArrowLeft,
  Bookmark,
  Check,
  Highlighter,
  Languages,
  List,
  Library,
  MoreHorizontal,
  Search,
  Settings,
  Sparkles,
  Volume2,
  X,
} from '@lucide/vue'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { useDismissOnOutside } from '@/composables/useDismissOnOutside'
import { useHistoryLayer } from '@/composables/useHistoryLayer'
import { useLocale } from '@/i18n'
import type { FulltextTranslateController } from '@/fulltext-translate/FulltextTranslateController'
import type { TranslationDisplayMode } from '@/fulltext-translate/types'
import ChapterTitleLabel from './ChapterTitleLabel.vue'
import { isTouchUi } from './touchUi'
import SidebarToggleIcon from './SidebarToggleIcon.vue'
import CompactTopBar from './compact/CompactTopBar.vue'
import CompactBottomBar from './compact/CompactBottomBar.vue'
import CompactMoreMenu from './compact/CompactMoreMenu.vue'
import CompactRightRail from './compact/CompactRightRail.vue'
import { useCompactSideAnchor } from './composables/useCompactSideAnchor'
import { HEADER_BAR_PX } from './constants'
import type { BookTextDirection } from './textDirection'
import FulltextTranslateButton from '@/components/fulltext/FulltextTranslateButton.vue'
import FulltextTranslateSettings from '@/components/fulltext/FulltextTranslateSettings.vue'
import type { AiTranslatorContextDeps } from '@/services/translator'
import type { ITextToSpeech } from '@/services/tts/ITextToSpeech'
import TtsSessionControls from '@/components/tts/TtsSessionControls.vue'
import TtsSettingsPanel from '@/components/tts/TtsSettingsPanel.vue'
import { popFromTriggerClass, useAppWindowControls, useReaderDismissMask, useReaderOverlayMenu } from '@/composables'
import AppWindowCaptionInset from '@/components/window/AppWindowCaptionInset.vue'
import { useWindowDrag } from '@/window/windowDrag'

const props = defineProps<{
  translatorDeps: AiTranslatorContextDeps
  isCompact: boolean
  visible: boolean
  isReady?: boolean
  title: string
  translatedTitle?: string
  isBookmarked: boolean
  isSidebarOpen: boolean
  isCaptionColumn?: boolean
  showToc: boolean
  showMarks: boolean
  showAi: boolean
  showSettings: boolean
  showFormat?: boolean
  showProgress: boolean
  showZoom?: boolean
  showBottomBar: boolean
  showSearch: boolean
  canSearch: boolean
  textDirection?: BookTextDirection
  supportsReadingFormat?: boolean
  supportsZoom?: boolean
  tts?: ITextToSpeech | null
  canTts?: boolean
  ttsActive?: boolean
  ttsLoading?: boolean
  canFulltext?: boolean
  fulltextEnabled?: boolean
  fulltextDisplayMode?: TranslationDisplayMode
  fulltextBusy?: boolean
  fulltextController?: FulltextTranslateController | null
  ttsInTranslation?: boolean
  fulltextSettingsRequest?: number
  canAddToShelf?: boolean
}>()

const emit = defineEmits<{
  sidebar: []
  toc: []
  marks: []
  ai: []
  bookmark: []
  close: []
  settings: []
  format: []
  progress: []
  zoom: []
  find: []
  'add-to-shelf': []
  tts: []
  'tts-close': []
  'tts-settings': []
  'fulltext-settings': []
  'update:showBottomBar': [value: boolean]
  'update:ttsInTranslation': [value: boolean]
}>()

const { t } = useLocale()
const { onCaptionDoubleClick, captionHostDir } = useAppWindowControls(
  hasHostContext()
    ? { appWindow: getHostContext().appWindow, device: getHostContext().device }
    : undefined,
)
const { dragAttrs, noDragAttrs } = useWindowDrag()
const chromeTextDir = computed(() => props.textDirection ?? 'ltr')
const supportsTouch = isTouchUi()
const useCompactMenu = computed(() => supportsTouch && props.isCompact)
const moreOpen = ref(false)
const showTtsSettings = ref(false)
const showFulltextSettings = ref(false)
const moreMenuEl = ref<HTMLElement | null>(null)
const compactTopBarRef = ref<{ moreTriggerEl: HTMLElement | null } | null>(null)
const compactMoreTriggerEl = computed(() => compactTopBarRef.value?.moreTriggerEl ?? null)
const {
  menuEl: compactMoreMenuEl,
  menuStyle: compactMoreMenuStyle,
  menuAbove: compactMoreAbove,
  rootEl: compactMoreRootEl,
  triggerDir: compactMoreDir,
  syncMenuPosition: syncCompactMoreMenuPosition,
} = useReaderOverlayMenu(compactMoreTriggerEl)
const settingsPanelEl = ref<HTMLElement | null>(null)
const ttsNavEl = ref<HTMLElement | null>(null)
const ttsSettingsEl = ref<HTMLElement | null>(null)
const fulltextNavEl = ref<HTMLElement | null>(null)
const fulltextSettingsEl = ref<HTMLElement | null>(null)
const isTtsBusy = computed(() => !!props.ttsLoading || !!props.ttsActive)
const canUseFulltext = computed(() => !!props.canFulltext)
const showReadingFormat = computed(() => props.supportsReadingFormat === true)
const showFulltextTopButton = computed(() => canUseFulltext.value && !!props.fulltextEnabled)
const showToolsGroup = computed(
  () => canUseFulltext.value || !!props.canTts || !props.showAi,
)
const showCompactRail = computed(
  () => canUseFulltext.value || !props.showAi || (!!props.canTts && !isTtsBusy.value),
)
const compactOverlayEl = ref<HTMLElement | null>(null)
const compactSideEl = ref<HTMLElement | null>(null)
const { top: compactSideTop } = useCompactSideAnchor({
  overlayEl: compactOverlayEl,
  sideEl: compactSideEl,
  isActive: () => props.visible,
})

useHistoryLayer(
  moreOpen,
  () => {
    moreOpen.value = false
  },
)

watch(
  () => props.visible,
  (visible) => {
    if (!visible) {
      moreOpen.value = false
    }
  },
)

useDismissOnOutside({
  isOpen: moreOpen,
  getRoots: () => [
    moreMenuEl.value,
    compactMoreMenuEl.value,
    compactMoreTriggerEl.value,
    document.querySelector<HTMLElement>('[data-id="reader-compact-more"]'),
  ],
  onDismiss: () => {
    moreOpen.value = false
  },
})

useDismissOnOutside({
  isOpen: () => props.showSettings && !useCompactMenu.value,
  getRoots: () => [
    moreMenuEl.value,
    settingsPanelEl.value,
    ...document.querySelectorAll<HTMLElement>('[data-reader-overlay]'),
  ],
  onDismiss: () => {
    if (props.showSettings) {
      emit('settings')
    }
  },
})

useDismissOnOutside({
  isOpen: showTtsSettings,
  getRoots: () => [ttsNavEl.value, ttsSettingsEl.value],
  onDismiss: () => {
    showTtsSettings.value = false
  },
})

useDismissOnOutside({
  isOpen: showFulltextSettings,
  getRoots: () => [
    fulltextNavEl.value,
    fulltextSettingsEl.value,
    moreMenuEl.value,
    ...document.querySelectorAll<HTMLElement>('[data-reader-overlay]'),
  ],
  onDismiss: () => {
    showFulltextSettings.value = false
  },
})

useHistoryLayer(
  showTtsSettings,
  () => {
    showTtsSettings.value = false
  },
)

useHistoryLayer(
  () => !useCompactMenu.value && showFulltextSettings.value,
  () => {
    showFulltextSettings.value = false
  },
)

useReaderDismissMask(moreOpen, () => {
  moreOpen.value = false
})

useReaderDismissMask(
  () => props.showSettings && !useCompactMenu.value,
  () => {
    if (props.showSettings) {
      emit('settings')
    }
  },
)

useReaderDismissMask(
  () => showTtsSettings.value && !useCompactMenu.value,
  () => {
    showTtsSettings.value = false
  },
)

useReaderDismissMask(
  () => showFulltextSettings.value && !useCompactMenu.value,
  () => {
    showFulltextSettings.value = false
  },
)

const CLOSE_CLICK_GUARD_MS = 500
const isRevealed = computed(() => props.isReady !== false)
const isCloseClickGuarded = ref(false)
let closeClickGuardTimer = 0

const armCloseClickGuard = () => {
  isCloseClickGuarded.value = true
  window.clearTimeout(closeClickGuardTimer)
  closeClickGuardTimer = window.setTimeout(() => {
    isCloseClickGuarded.value = false
  }, CLOSE_CLICK_GUARD_MS)
}

watch(
  () => props.visible,
  (visible) => {
    if (!visible) {
      moreOpen.value = false
      showTtsSettings.value = false
      showFulltextSettings.value = false
    }
  },
)

watch(isRevealed, (revealed) => {
  if (!revealed) {
    moreOpen.value = false
    showTtsSettings.value = false
    showFulltextSettings.value = false
  }
})

watch(
  () => props.showSearch,
  (isSearchOpen) => {
    if (isSearchOpen) {
      moreOpen.value = false
      showTtsSettings.value = false
      showFulltextSettings.value = false
      return
    }
    armCloseClickGuard()
  },
)

watch(
  () => props.showSettings,
  (open) => {
    if (open) {
      showTtsSettings.value = false
      showFulltextSettings.value = false
    }
  },
)

watch(
  () => props.showFormat,
  (open) => {
    if (open) {
      showTtsSettings.value = false
      showFulltextSettings.value = false
    }
  },
)

watch(isTtsBusy, (busy) => {
  if (!busy) {
    showTtsSettings.value = false
  }
})

onBeforeUnmount(() => {
  window.clearTimeout(closeClickGuardTimer)
})

const onCloseTab = () => {
  if (isCloseClickGuarded.value) {
    return
  }
  emit('close')
}

const toggleMore = async () => {
  const nextOpen = !moreOpen.value
  if (nextOpen && props.showSettings) {
    emit('settings')
  }
  if (nextOpen && props.showFormat) {
    emit('format')
  }
  if (nextOpen) {
    showTtsSettings.value = false
    showFulltextSettings.value = false
  }
  moreOpen.value = nextOpen
  if (nextOpen && useCompactMenu.value) {
    await syncCompactMoreMenuPosition({ maxHeight: 160 })
  }
}

const openTtsSettings = () => {
  moreOpen.value = false
  if (props.showSettings) {
    emit('settings')
  }
  if (props.showFormat) {
    emit('format')
  }
  if (useCompactMenu.value) {
    emit('tts-settings')
    return
  }
  showTtsSettings.value = true
}

const closeTts = () => {
  showTtsSettings.value = false
  emit('tts-close')
}

const openFulltextSettings = () => {
  moreOpen.value = false
  if (props.showSettings) {
    emit('settings')
  }
  if (props.showFormat) {
    emit('format')
  }
  showTtsSettings.value = false
  if (useCompactMenu.value) {
    emit('fulltext-settings')
    return
  }
  showFulltextSettings.value = true
}

watch(
  () => props.fulltextSettingsRequest,
  (request) => {
    if (!request || useCompactMenu.value) {
      return
    }
    openFulltextSettings()
  },
)

const onMoreFulltextClick = () => {
  if (props.fulltextEnabled) {
    moreOpen.value = false
    showFulltextSettings.value = false
    void props.fulltextController?.closeFulltextTranslation()
    return
  }
  openFulltextSettings()
}

const onMoreTtsClick = () => {
  moreOpen.value = false
  if (isTtsBusy.value) {
    closeTts()
    return
  }
  emit('tts')
}

const onMenuAction = (action: () => void) => {
  moreOpen.value = false
  action()
}

const menuItemClass =
  'flex w-full min-w-0 items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-accent'
const menuIconClass = 'size-4 shrink-0 text-muted-foreground'
const menuCheckClass = 'ms-auto size-4 shrink-0 text-primary'
const menuGroupClass = 'min-w-0 truncate px-2 pb-1 pt-1.5 text-xs text-muted-foreground'
</script>

<template>
  <div
    v-if="!useCompactMenu"
    class="relative z-30 flex h-[var(--chrome-top-safe)] w-full shrink-0 items-center gap-1 overflow-visible border-b px-2 pt-safe-t" v-bind="dragAttrs"
    :class="isRevealed ? '' : 'invisible'"
    :aria-hidden="!isRevealed"
    :dir="captionHostDir"
    :style="{
      background: 'var(--content-background)',
      paddingLeft: 'calc(0.5rem + var(--safe-l))',
      paddingRight: 'calc(0.5rem + var(--safe-r))',
    }"
    data-id="reader-float-menu"
    @dblclick="onCaptionDoubleClick"
  >
    <AppWindowCaptionInset :visible="isCaptionColumn" />
    <div class="flex min-w-0 flex-1 items-center gap-1" data-id="reader-float-menu-row" :dir="chromeTextDir">
    <div class="flex items-center gap-1" v-bind="noDragAttrs">
      <Button
        size="icon-sm"
        :variant="isSidebarOpen ? 'secondary' : 'ghost'"
        type="button"
        data-id="toggle-sidebar"
        :title="isSidebarOpen ? t('tabs.hideSidebar', 'Hide sidebar') : t('tabs.showSidebar', 'Show sidebar')"
        :aria-expanded="isSidebarOpen"
        @click="emit('sidebar')"
      >
        <SidebarToggleIcon :is-expanded="isSidebarOpen" />
      </Button>
      <Button
        size="icon-sm"
        :variant="showToc ? 'secondary' : 'ghost'"
        type="button"
        data-id="toggle-toc"
        :title="t('reader.toc', 'Contents')"
        @click="emit('toc')"
      >
        <List />
      </Button>
    </div>
    <ChapterTitleLabel
      class="min-w-0 flex-1 px-2 text-sm text-muted-foreground"
      :title="title"
      :translated-title="translatedTitle"
      :fulltext-enabled="fulltextEnabled"
      :display-mode="fulltextDisplayMode"
    />
    <div
      v-show="showSearch"
      class="ms-auto flex w-full min-w-0 max-w-[480px] shrink-0" v-bind="noDragAttrs"
      :style="{ height: `${HEADER_BAR_PX}px` }"
    >
      <div
        class="min-w-0 flex-1"
        :dir="chromeTextDir"
      >
        <slot name="search" />
      </div>
    </div>
    <div class="flex h-full items-center gap-1" v-bind="noDragAttrs">
    <template v-if="!showSearch">
    <slot name="tools" />
    <Button
      v-if="showMarks"
      size="icon-sm"
      variant="ghost"
      type="button"
      data-id="toggle-marks"
      :title="t('reader.marks', 'Annotations')"
      @click="emit('marks')"
    >
      <Highlighter />
    </Button>
    <div
      v-if="canTts && isTtsBusy"
      ref="ttsNavEl"
      class="relative flex items-center rounded-full" v-bind="noDragAttrs"
    >
      <TtsSessionControls
        plain
        show-space-hint
        :stroke-width="1.5"
        :tts="tts"
        :loading="ttsLoading"
        @settings="openTtsSettings"
        @cancel="closeTts"
      />
      <Transition name="pop-scale">
      <div
        v-if="showTtsSettings && tts"
        ref="ttsSettingsEl"
        class="pop-scale pop-origin-top-end absolute end-0 top-full z-40 mt-1" v-bind="noDragAttrs"
        :dir="chromeTextDir"
      >
        <TtsSettingsPanel
          :translator-deps="translatorDeps"
          :tts="tts"
          :can-fulltext="canFulltext"
          :fulltext-enabled="fulltextEnabled"
          :fulltext-display-mode="fulltextDisplayMode"
          :tts-in-translation="ttsInTranslation"
          @close="closeTts"
          @update:tts-in-translation="emit('update:ttsInTranslation', $event)"
        />
      </div>
      </Transition>
    </div>
    <div
      v-if="showFulltextTopButton"
      ref="fulltextNavEl"
      class="relative" v-bind="noDragAttrs"
    >
      <FulltextTranslateButton
        :is-busy="fulltextBusy"
        :stroke-width="1.5"
        @click="openFulltextSettings"
      />
      <Transition name="pop-scale">
      <div
        v-if="showFulltextSettings && fulltextController"
        ref="fulltextSettingsEl"
        class="pop-scale pop-origin-top-end absolute end-0 top-full z-40 mt-1" v-bind="noDragAttrs"
        :dir="chromeTextDir"
      >
        <FulltextTranslateSettings
          :controller="fulltextController"
          @confirmed="showFulltextSettings = false"
          @closed-translate="showFulltextSettings = false"
        />
      </div>
      </Transition>
    </div>
    <div
      ref="moreMenuEl"
      class="relative" v-bind="noDragAttrs"
    >
      <Button
        size="icon-sm"
        :variant="moreOpen || showSettings ? 'secondary' : 'ghost'"
        type="button"
        :title="t('reader.more', 'More')"
        @click="toggleMore"
      >
        <MoreHorizontal />
      </Button>
      <Transition name="pop-scale">
      <div
        v-if="moreOpen"
        class="pop-scale pop-origin-top-end absolute end-0 top-full z-40 mt-1 flex w-max min-w-44 max-w-[min(20rem,calc(100vw-2.5rem))] flex-col gap-1 rounded-md border bg-popover p-2.5 shadow-md" v-bind="noDragAttrs"
        :dir="chromeTextDir"
      >
        <button
          v-if="canAddToShelf"
          :class="menuItemClass"
          type="button"
          data-id="add-opened-book-to-shelf"
          @click="onMenuAction(() => emit('add-to-shelf'))"
        >
          <Library :class="menuIconClass" />
          <span class="min-w-0 truncate" :title="t('bookshelf.addOpenedBookConfirm', 'Add to shelf')">
            {{ t('bookshelf.addOpenedBookConfirm', 'Add to shelf') }}
          </span>
        </button>
        <div
          v-if="canAddToShelf"
          class="my-1 h-px bg-border"
        />
        <template v-if="showToolsGroup">
          <div :class="menuGroupClass">
            {{ t('reader.menuTools', 'Aids') }}
          </div>
          <button
            v-if="canUseFulltext"
            :class="menuItemClass"
            type="button"
            data-id="toggle-fulltext-translate"
            :aria-pressed="!!fulltextEnabled"
            @click="onMoreFulltextClick"
          >
            <Languages :class="menuIconClass" />
            <span class="min-w-0 truncate" :title="t('reader.fulltextTranslate', 'Full-text translate')">
              {{ t('reader.fulltextTranslate', 'Full-text translate') }}
            </span>
            <Check v-if="fulltextEnabled" :class="menuCheckClass" />
          </button>
          <button
            v-if="canTts"
            :class="menuItemClass"
            type="button"
            data-id="toggle-tts"
            :aria-pressed="isTtsBusy"
            @click="onMoreTtsClick"
          >
            <Volume2 :class="menuIconClass" />
            <span class="min-w-0 truncate" :title="t('reader.tts', 'Read aloud')">
              {{ t('reader.tts', 'Read aloud') }}
            </span>
            <Check v-if="isTtsBusy" :class="menuCheckClass" />
          </button>
          <button
            v-if="!showAi"
            :class="menuItemClass"
            type="button"
            data-id="toggle-ai"
            @click="onMenuAction(() => emit('ai'))"
          >
            <Sparkles :class="menuIconClass" :stroke-width="1.75" />
            <span class="min-w-0 truncate" :title="t('reader.ai', 'AI')">
              {{ t('reader.ai', 'AI') }}
            </span>
          </button>
          <div class="my-1 h-px bg-border" />
        </template>
        <div :class="menuGroupClass">
          {{ t('reader.menuMarks', 'Annotations') }}
        </div>
        <button
          :class="[menuItemClass, isBookmarked ? 'text-primary' : '']"
          type="button"
          @click="onMenuAction(() => emit('bookmark'))"
        >
          <Bookmark
            :class="[menuIconClass, isBookmarked ? 'fill-current' : '']"
          />
          <span class="min-w-0 truncate" :title="t('reader.bookmark', 'Bookmark')">
            {{ t('reader.bookmark', 'Bookmark') }}
          </span>
        </button>
        <button
          :class="menuItemClass"
          type="button"
          data-id="toggle-marks"
          :aria-pressed="showMarks"
          @click="onMenuAction(() => emit('marks'))"
        >
          <Highlighter :class="menuIconClass" />
          <span class="min-w-0 truncate" :title="t('reader.marks', 'Annotations')">
            {{ t('reader.marks', 'Annotations') }}
          </span>
          <Check v-if="showMarks" :class="menuCheckClass" />
        </button>
        <div class="my-1 h-px bg-border" />
        <div :class="menuGroupClass">
          {{ t('reader.menuView', 'View') }}
        </div>
        <button
          v-if="canSearch"
          :class="menuItemClass"
          type="button"
          :aria-pressed="showSearch"
          @click="onMenuAction(() => emit('find'))"
        >
          <Search :class="menuIconClass" />
          <span class="min-w-0 truncate" :title="t('reader.findInDocument', 'Find in document')">
            {{ t('reader.findInDocument', 'Find in document') }}
          </span>
          <Check v-if="showSearch" :class="menuCheckClass" />
        </button>
        <button
          :class="menuItemClass"
          type="button"
          @click="onMenuAction(() => emit('settings'))"
        >
          <Settings :class="menuIconClass" />
          <span class="min-w-0 truncate" :title="t('reader.settings', 'Settings')">
            {{ t('reader.settings', 'Settings') }}
          </span>
        </button>
      </div>
      </Transition>
      <Transition name="pop-scale">
      <div
        v-if="showSettings"
        ref="settingsPanelEl"
        class="pop-scale pop-origin-top-end absolute end-0 top-full z-40 mt-1" v-bind="noDragAttrs"
        :dir="chromeTextDir"
      >
        <slot name="settings" />
      </div>
      </Transition>
      <Transition name="pop-scale">
      <div
        v-if="showFulltextSettings && fulltextController && !showFulltextTopButton"
        ref="fulltextSettingsEl"
        class="pop-scale pop-origin-top-end absolute end-0 top-full z-40 mt-1" v-bind="noDragAttrs"
        :dir="chromeTextDir"
      >
        <FulltextTranslateSettings
          :controller="fulltextController"
          @confirmed="showFulltextSettings = false"
          @closed-translate="showFulltextSettings = false"
        />
      </div>
      </Transition>
    </div>
    <Button
      size="icon-sm"
      variant="ghost"
      type="button"
      :class="isCloseClickGuarded ? 'pointer-events-none' : ''"
      :title="t('reader.close', 'Close')"
      @click="onCloseTab"
    >
      <X />
    </Button>
    </template>
    </div>
    </div>
  </div>

  <template v-else>
    <div
      ref="compactOverlayEl"
      class="pointer-events-none absolute inset-0 col-start-1 row-start-1 row-span-3"
      :class="isRevealed ? '' : 'invisible'"
      :aria-hidden="!isRevealed"
    >
    <Transition name="reader-compact-header">
      <CompactTopBar
        v-if="visible"
        ref="compactTopBarRef"
        class="pointer-events-auto !absolute inset-x-0 top-0 z-[60]"
        :tools-dir="chromeTextDir"
        :title="title"
        :translated-title="translatedTitle"
        :fulltext-enabled="fulltextEnabled"
        :fulltext-display-mode="fulltextDisplayMode"
        :is-sidebar-open="isSidebarOpen"
        :is-caption-column="isCaptionColumn"
        :more-open="moreOpen"
        @sidebar="emit('sidebar')"
        @more="toggleMore"
      />
    </Transition>
      <Teleport
        v-if="compactMoreRootEl"
        :to="compactMoreRootEl"
      >
        <Transition name="pop-scale">
        <div
          v-if="moreOpen"
          ref="compactMoreMenuEl"
          :class="popFromTriggerClass(compactMoreAbove)"
          class="pointer-events-auto z-40" v-bind="noDragAttrs"
          data-reader-overlay
          :dir="compactMoreDir"
          :style="compactMoreMenuStyle"
        >
          <CompactMoreMenu
            :can-search="canSearch"
            :show-search="showSearch"
            :is-bookmarked="isBookmarked"
            :can-add-to-shelf="canAddToShelf"
            @find="onMenuAction(() => emit('find'))"
            @bookmark="onMenuAction(() => emit('bookmark'))"
            @add-to-shelf="onMenuAction(() => emit('add-to-shelf'))"
          />
        </div>
        </Transition>
      </Teleport>
    <div
      v-if="visible"
      class="pointer-events-none absolute inset-x-0 z-30 overflow-visible"
      :style="{ top: 'var(--chrome-top-float-safe)', bottom: 'var(--chrome-bottom-float-safe)' }"
      :dir="chromeTextDir"
      data-id="reader-compact-menus"
    >
      <slot v-if="showProgress" name="progress" />
      <slot v-if="showZoom" name="zoom" />
    </div>
    <div
      ref="compactSideEl"
      class="pointer-events-none absolute end-[max(0.75rem,var(--safe-r))] z-30 flex -translate-y-1/2 flex-col items-center gap-2 rtl:end-[max(0.75rem,var(--safe-l))]"
      :style="{ top: compactSideTop }"
      :dir="chromeTextDir"
      data-id="reader-compact-side"
    >
      <Transition name="reader-compact-rail">
        <CompactRightRail v-if="visible" square>
          <Button
            size="icon-sm"
            variant="ghost"
            type="button"
            data-id="reader-compact-back"
            v-bind="noDragAttrs"
            class="rounded-full"
            :class="isCloseClickGuarded ? 'pointer-events-none' : ''"
            :title="t('reader.back', 'Back')"
            :aria-label="t('reader.back', 'Back')"
            @click="onCloseTab"
          >
            <ArrowLeft class="size-4 rtl:-scale-x-100" />
          </Button>
        </CompactRightRail>
      </Transition>
      <Transition name="reader-compact-rail">
        <CompactRightRail v-if="visible && showCompactRail">
          <div
            v-if="canUseFulltext"
            ref="fulltextNavEl"
            class="relative" v-bind="noDragAttrs"
          >
            <FulltextTranslateButton
              size="icon-sm"
              :class="fulltextEnabled
                ? 'rounded-full bg-brand-primary text-white hover:bg-brand-primary/90 hover:text-white'
                : 'rounded-full'"
              :is-busy="fulltextBusy"
              @click="openFulltextSettings"
            />
          </div>
          <Button
            v-if="!showAi"
            size="icon-sm"
            variant="ghost"
            class="rounded-full"
            type="button"
            data-id="toggle-ai"
            :title="t('reader.ai', 'AI')"
            @click="emit('ai')"
          >
            <Sparkles :stroke-width="1.75" />
          </Button>
          <Button
            v-if="canTts && !isTtsBusy"
            size="icon-sm"
            variant="ghost"
            class="rounded-full"
            type="button"
            data-id="toggle-tts"
            :title="t('reader.tts', 'Read aloud')"
            @click="emit('tts')"
          >
            <Volume2 />
          </Button>
        </CompactRightRail>
      </Transition>
      <TtsSessionControls
        v-if="visible && canTts && isTtsBusy"
        layout="vertical"
        :tts="tts"
        :loading="ttsLoading"
        @settings="openTtsSettings"
        @cancel="closeTts"
      />
    </div>
    <Transition name="reader-compact-bar">
      <CompactBottomBar
        v-if="visible"
        class="pointer-events-auto !absolute inset-x-0 bottom-0 z-[60]"
        :dir="chromeTextDir"
        :show-toc="showToc"
        :show-marks="showMarks"
        :show-progress="showProgress"
        :show-zoom="showZoom"
        :show-settings="showSettings"
        :show-format="showFormat"
        :show-reading-format="showReadingFormat"
        :show-settings-button="!showReadingFormat"
        :show-zoom-button="supportsZoom"
        @toc="emit('toc')"
        @marks="emit('marks')"
        @progress="emit('progress')"
        @zoom="emit('zoom')"
        @format="emit('format')"
        @settings="emit('settings')"
      />
    </Transition>
    </div>
  </template>
</template>

<style scoped>
:deep(.reader-compact-header-enter-active),
:deep(.reader-compact-header-leave-active),
:deep(.reader-compact-bar-enter-active),
:deep(.reader-compact-bar-leave-active) {
  position: absolute;
  inset-inline: 0;
  transition: transform 0.2s ease;
}

:deep(.reader-compact-header-enter-active),
:deep(.reader-compact-header-leave-active) {
  top: 0;
  z-index: 60;
}

:deep(.reader-compact-bar-enter-active),
:deep(.reader-compact-bar-leave-active) {
  bottom: 0;
  z-index: 60;
}

:deep(.reader-compact-header-enter-from),
:deep(.reader-compact-header-leave-to) {
  transform: translateY(-100%);
}

:deep(.reader-compact-bar-enter-from),
:deep(.reader-compact-bar-leave-to) {
  transform: translateY(100%);
}

:deep(.reader-compact-rail-enter-active),
:deep(.reader-compact-rail-leave-active) {
  transition: transform 0.2s ease;
}

:deep(.reader-compact-rail-enter-from),
:deep(.reader-compact-rail-leave-to) {
  transform: translateX(150%);
}

:deep([dir='rtl'] .reader-compact-rail-enter-from),
:deep([dir='rtl'] .reader-compact-rail-leave-to) {
  transform: translateX(-150%);
}
</style>
