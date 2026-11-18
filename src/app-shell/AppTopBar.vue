<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ArrowLeft, Maximize, Minimize, Plus, Search, Settings } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { FOLDER_TREE_BREAKPOINT, IMPORT_LABEL_MIN_WIDTH } from '@/bookshelf/bookshelfLayout'
import BookshelfMoreMenu from '@/bookshelf/BookshelfMoreMenu.vue'
import BookshelfToolbar from '@/bookshelf/BookshelfToolbar.vue'
import { UNCATEGORIZED_FOLDER_ID } from '@/bookshelf/types'
import { useBookshelfStore } from '@/bookshelf/useBookshelfStore'
import { useAppWindowControls } from '@/composables'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'
import AppWindowCaptionInset from '@/window/AppWindowCaptionInset.vue'
import AppWindowControls from '@/window/AppWindowControls.vue'

const props = defineProps<{
  shellWidth: number
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const homeShell = useHomeShellStore()
const isSearchOpen = ref(false)
const searchInputRef = ref<HTMLInputElement | null>(null)
const showShelfTools = computed(
  () => !bookshelf.isInitialLoading && bookshelf.resources.length > 0,
)
const isShelfEmpty = computed(
  () => !bookshelf.isInitialLoading && bookshelf.resources.length === 0,
)
const isNarrowShell = computed(
  () => props.shellWidth > 0 && props.shellWidth < IMPORT_LABEL_MIN_WIDTH,
)
const readViewportWidth = () => {
  if (typeof window === 'undefined') {
    return 0
  }
  return window.visualViewport?.width ?? window.innerWidth
}
const viewportWidth = ref(readViewportWidth())
const isNarrowViewport = computed(
  () => viewportWidth.value > 0 && viewportWidth.value < FOLDER_TREE_BREAKPOINT,
)
const showSearch = computed(
  () => showShelfTools.value && !bookshelf.isEditing && !bookshelf.isMobileFolderBrowse,
)
const mobileFolderBrowseName = computed(() => {
  if (bookshelf.resolvedFolderId === UNCATEGORIZED_FOLDER_ID) {
    return t('bookshelf.folderUncategorized', 'Uncategorized')
  }
  return bookshelf.folders.find((folder) => folder.id === bookshelf.resolvedFolderId)?.name ?? ''
})
const onFolderBrowseBack = () => {
  window.history.back()
}
const showShelfActions = computed(() => !isSearchOpen.value && !bookshelf.isEditing)
const isSearchFill = computed(() => isSearchOpen.value && showSearch.value)
const isBarFill = computed(() => isSearchFill.value || bookshelf.isEditing)
const searchPlaceholder = computed(() =>
  t('bookshelf.filterInFiles', 'Filter in {count} files', { count: bookshelf.resources.length }),
)
const hasKeyword = computed(() => bookshelf.keyword.trim() !== '')
const matchedCount = computed(() => bookshelf.filteredResources.length)
const { onCaptionDoubleClick, isFullscreen, toggleFullscreen } = useAppWindowControls()
// Phones, tablets, and native shells are already edge-to-edge. Only a desktop can toggle fullscreen.
const canShowShelfFullscreen = computed(
  () => !hasHostContext() || getHostContext().device.getDeviceType() === 'desktop',
)

const closeSearch = () => {
  isSearchOpen.value = false
  bookshelf.setShelfSearchOpen(false)
  bookshelf.setKeyword('')
}

const openSearch = async () => {
  isSearchOpen.value = true
  bookshelf.setShelfSearchOpen(true)
  await nextTick()
  searchInputRef.value?.focus()
}

const onSearchKeydown = (event: KeyboardEvent) => {
  if (event.key === 'Escape') {
    event.preventDefault()
    closeSearch()
  }
}

watch(showShelfTools, (visible) => {
  if (!visible) {
    closeSearch()
  }
})

watch(
  () => bookshelf.isMobileFolderBrowse,
  (active) => {
    if (active) {
      closeSearch()
    }
  },
)

onMounted(() => {
  const onViewportResize = () => {
    viewportWidth.value = readViewportWidth()
  }
  onViewportResize()
  window.addEventListener('resize', onViewportResize)
  window.visualViewport?.addEventListener('resize', onViewportResize)
  onBeforeUnmount(() => {
    window.removeEventListener('resize', onViewportResize)
    window.visualViewport?.removeEventListener('resize', onViewportResize)
  })
})
</script>

<template>
  <header
    class="h-12 shrink-0 items-center gap-2 [-webkit-app-region:drag]" data-tauri-drag-region
    :class="[
      isBarFill ? 'flex' : 'grid grid-cols-[1fr_auto_1fr]',
      isNarrowViewport ? 'ps-3 pe-3' : 'ps-3 pe-3',
      isShelfEmpty ? '' : 'border-b',
    ]"
    data-id="app-top-bar"
    @dblclick="onCaptionDoubleClick"
  >
    <template v-if="isSearchFill">
      <div class="flex min-w-0 flex-1 items-center">
        <AppWindowCaptionInset />
      </div>
      <div class="flex w-full min-w-0 max-w-[768px] items-center gap-2" @dblclick.stop>
        <div class="flex h-8 min-w-0 flex-1 items-center gap-2 rounded-md bg-muted/50 px-2">
          <Search class="size-4 shrink-0 text-muted-foreground" />
          <input
            ref="searchInputRef"
            class="h-full min-w-0 flex-1 appearance-none bg-transparent text-sm outline-none"
            type="search"
            data-id="bookshelf-search"
            :value="bookshelf.keyword"
            :placeholder="searchPlaceholder"
            :aria-label="searchPlaceholder"
            @input="bookshelf.setKeyword(($event.target as HTMLInputElement).value)"
            @keydown="onSearchKeydown"
          >
          <span
            v-if="hasKeyword"
            class="shrink-0 tabular-nums text-xs text-muted-foreground"
            data-id="bookshelf-search-count"
          >
            {{ matchedCount }}
          </span>
        </div>
        <button
          type="button"
          class="shrink-0 text-sm text-muted-foreground hover:text-foreground"
          data-id="bookshelf-search-toggle"
          @mousedown.prevent
          @click="closeSearch"
        >
          {{ t('bookshelf.cancel', 'Cancel') }}
        </button>
      </div>
      <div class="flex h-full min-w-0 flex-1 items-center justify-end [&_button]:text-foreground/80">
        <AppWindowControls />
      </div>
    </template>
    <template v-else-if="bookshelf.isEditing">
      <div
        class="flex min-w-0 items-center"
        :class="isNarrowShell ? 'shrink-0' : 'flex-1'"
      >
        <AppWindowCaptionInset />
      </div>
      <BookshelfToolbar
        class="min-w-0"
        :class="isNarrowShell ? 'flex-1' : 'w-[400px] max-w-full'"
        fill
      />
      <div
        class="flex h-full min-w-0 items-center justify-end [&_button]:text-foreground/80"
        :class="isNarrowShell ? 'shrink-0' : 'flex-1'"
      >
        <AppWindowControls />
      </div>
    </template>
    <template v-else>
    <div class="flex min-w-0 items-center justify-start">
      <AppWindowCaptionInset />
      <div
        v-if="bookshelf.isMobileFolderBrowse"
        class="flex min-w-0 items-center"
        data-id="bookshelf-folder-browse"
      >
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="[-webkit-app-region:no-drag]" data-tauri-drag-region="false"
          data-id="bookshelf-folder-back"
          :title="t('reader.back', 'Back')"
          :aria-label="t('reader.back', 'Back')"
          @click="onFolderBrowseBack"
        >
          <ArrowLeft class="size-4 stroke-[1.5] rtl:-scale-x-100" />
        </Button>
        <span
          class="min-w-0 truncate text-sm font-normal"
          data-id="bookshelf-folder-name"
          :title="mobileFolderBrowseName"
        >
          {{ mobileFolderBrowseName }}
        </span>
      </div>
      <BookshelfToolbar
        v-else-if="showShelfTools"
        class="min-w-0"
      />
    </div>
    <div
      class="min-w-0 text-sm font-medium"
      :class="isNarrowViewport ? 'w-0 overflow-hidden px-0' : 'px-2'"
      data-id="home-title"
    >
      {{ isNarrowViewport ? '' : t('bookshelf.title', 'Bookshelf') }}
    </div>
    <div class="flex h-full items-center justify-end [&_button]:text-foreground/80">
      <Button
        v-if="showShelfActions && showSearch"
        type="button"
        size="icon-sm"
        variant="ghost"
        class="[-webkit-app-region:no-drag]" data-tauri-drag-region="false"
        data-id="bookshelf-search-toggle"
        :title="t('bookshelf.search', 'Search')"
        :aria-expanded="false"
        @click="openSearch"
      >
        <Search class="size-3.5" />
      </Button>
      <Button
        v-if="showShelfActions && showShelfTools"
        type="button"
        size="icon-sm"
        variant="ghost"
        class="[-webkit-app-region:no-drag]" data-tauri-drag-region="false"
        data-id="bookshelf-import"
        :disabled="bookshelf.isImporting"
        :title="t('bookshelf.import', 'Import')"
        aria-haspopup="dialog"
        :aria-expanded="bookshelf.isImportPanelOpen"
        @click="bookshelf.openImportPanel()"
      >
        <Plus class="size-4" />
      </Button>
      <BookshelfMoreMenu
        v-if="showShelfActions && (isNarrowViewport || showShelfTools)"
        :is-narrow-toolbar="isNarrowShell"
        :shell-width="props.shellWidth"
        :show-system-settings="isNarrowViewport"
      />
      <div
        v-if="showShelfActions && !isNarrowViewport && showShelfTools"
        class="mx-1 h-4 w-px shrink-0 bg-border"
        data-id="bookshelf-top-divider"
      />
      <Button
        v-if="showShelfActions && !isNarrowViewport"
        type="button"
        size="icon-sm"
        variant="ghost"
        class="[-webkit-app-region:no-drag]" data-tauri-drag-region="false"
        data-id="toggle-user-rail"
        :title="t('app.systemSettings', 'System settings')"
        :aria-expanded="homeShell.isRailVisible"
        @click="homeShell.toggleRail()"
      >
        <Settings class="size-3.5" />
      </Button>
      <Button
        v-if="showShelfActions && !isNarrowViewport && canShowShelfFullscreen"
        type="button"
        size="icon-sm"
        variant="ghost"
        class="[-webkit-app-region:no-drag]" data-tauri-drag-region="false"
        data-id="app-fullscreen"
        :aria-pressed="isFullscreen"
        :title="isFullscreen ? t('reader.exitFullscreen', 'Exit fullscreen') : t('reader.fullscreen', 'Fullscreen')"
        @click="toggleFullscreen"
      >
        <Minimize v-if="isFullscreen" class="size-3.5" />
        <Maximize v-else class="size-3.5" />
      </Button>
      <AppWindowControls />
    </div>
    </template>
  </header>
</template>

<style scoped>
:deep(button),
:deep(input),
:deep(textarea),
:deep(select),
:deep(a) {
  -webkit-app-region: no-drag;
}
</style>
