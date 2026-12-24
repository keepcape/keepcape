<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { ArrowLeft, ListChecks, Maximize, Minimize, Plus, Search, Settings, UserRound } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { IMPORT_LABEL_MIN_WIDTH } from '@/bookshelf/bookshelfLayout'
import BookshelfMoreMenu from '@/components/bookshelf/BookshelfMoreMenu.vue'
import BookshelfToolbar from '@/components/bookshelf/BookshelfToolbar.vue'
import { UNCATEGORIZED_FOLDER_ID } from '@/bookshelf/types'
import { useBookshelfStore } from '@/stores/useBookshelfStore'
import { useAppWindowControls } from '@/composables'
import { useUiTextDirection } from '@/components/reader-chrome/textDirection'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useCurrentUser } from '@/components/user/useCurrentUser'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'
import { isAccountChildSection, isSettingsDrillSection, userSectionTitles } from '@/user-center/userSectionNav'
import AppWindowCaptionInset from '@/components/window/AppWindowCaptionInset.vue'
import { useWindowDrag } from '@/window/windowDrag'
import AppWindowControls from '@/components/window/AppWindowControls.vue'
import { useShelfHeaderChrome } from './useShelfHeaderChrome'

const props = defineProps<{
  shellWidth: number
}>()

const { t } = useLocale()
const currentUser = useCurrentUser(() =>
  hasHostContext() ? getHostContext().services.userSession : undefined,
)
const isLoggedIn = () => {
  currentUser.value
  return hasHostContext() && getHostContext().services.userSession.isLoggedIn()
}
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
const { isNarrowShelf: isNarrowViewport, isNativeShelf: isNativeShelfOs } = useShelfHeaderChrome(hasHostContext() ? getHostContext().device : undefined)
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
const { onCaptionDoubleClick, isFullscreen, toggleFullscreen, captionHostDir } = useAppWindowControls(
  hasHostContext()
    ? { appWindow: getHostContext().appWindow, device: getHostContext().device }
    : undefined,
)
const uiDir = useUiTextDirection()
const { dragAttrs, noDragAttrs } = useWindowDrag()
// Phones, tablets, and native shells are already edge-to-edge. Only a desktop can toggle fullscreen.
const canShowShelfFullscreen = computed(
  () => !hasHostContext() || getHostContext().device.getDeviceType() === 'desktop',
)
const shelfActionSize = computed(() => (isNativeShelfOs ? 'icon-lg' : 'icon-sm'))
const shelfIconClass = computed(() => (isNativeShelfOs ? 'size-5' : 'size-4.5'))
const shelfIconSmClass = computed(() => (isNativeShelfOs ? 'size-4' : 'size-4'))
const showHomePane = computed(() => !homeShell.isWide && homeShell.mobileHomeTab !== 'shelf')
const showPaneBack = computed(() => {
  if (homeShell.mobileHomeTab === 'mine') {
    return isAccountChildSection(homeShell.accountSection)
  }
  return homeShell.mobileHomeTab === 'settings'
})
const paneTitle = computed(() => {
  if (homeShell.mobileHomeTab === 'settings') {
    const section = homeShell.settingsSection
    if (section && isSettingsDrillSection(section)) {
      const item = userSectionTitles[section]
      return t(item.key, item.fallback)
    }
    return t('app.systemSettings', 'System settings')
  }
  const section = homeShell.accountSection
  if (section && isAccountChildSection(section)) {
    const item = userSectionTitles[section]
    return t(item.key, item.fallback)
  }
  return t('home.tabMine', 'Me')
})
const hasUserFace = computed(() => isLoggedIn() && !!currentUser.value?.userFace)
const onPaneBack = () => {
  if (homeShell.mobileHomeTab === 'settings') {
    if (isSettingsDrillSection(homeShell.settingsSection)) {
      homeShell.closeSettingsSection()
      return
    }
    homeShell.setMobileHomeTab('mine')
    return
  }
  homeShell.requestAccountRetreat()
}

const closeSearch = () => {
  isSearchOpen.value = false
  bookshelf.setShelfSearchOpen(false)
  bookshelf.setKeyword('')
}

const openSearch = async () => {
  isSearchOpen.value = true
  bookshelf.setShelfSearchOpen(true)
  bookshelf.dismissFolderList()
  bookshelf.setShelfFilter('all')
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

</script>

<template>
  <header
    class="group/shelf-header relative z-20 flex shrink-0 items-center" v-bind="dragAttrs"
    :class="isNarrowViewport
      ? 'bookshelf-chrome-glass h-[var(--shelf-header-h)] border-b border-border/30 pt-safe-t'
      : [isNativeShelfOs ? 'h-13' : 'h-12', isShelfEmpty ? '' : 'border-b border-border/60']"
    :dir="captionHostDir"
    data-id="app-top-bar"
    @dblclick="onCaptionDoubleClick"
  >
    <AppWindowCaptionInset />
    <div
      class="h-full min-w-0 flex-1 items-center gap-2 ps-3 pe-3"
      :class="isBarFill && !showHomePane ? 'flex' : 'grid grid-cols-[1fr_auto_1fr]'"
      :dir="uiDir"
    >
    <template v-if="showHomePane">
      <div class="flex h-full min-w-0 items-center justify-start">
        <Button
          v-if="showPaneBack"
          type="button"
          :size="shelfActionSize"
          variant="ghost"
          v-bind="noDragAttrs"
          data-id="home-pane-back"
          :title="t('userCenter.back', 'Back')"
          :aria-label="t('userCenter.back', 'Back')"
          @click="onPaneBack"
        >
          <ArrowLeft :class="[shelfIconSmClass, 'rtl:-scale-x-100']" />
        </Button>
      </div>
      <h2
        class="min-w-0 truncate px-2 text-center text-sm font-medium"
        data-id="home-pane-title"
      >
        {{ paneTitle }}
      </h2>
      <div class="flex h-full min-w-0 items-center justify-end">
        <AppWindowControls />
      </div>
    </template>
    <template v-else-if="isSearchFill">
      <div class="flex min-w-0 flex-1 items-center" />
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
      <div class="flex h-full min-w-0 flex-1 items-center justify-end [&_button]:text-foreground/55">
        <AppWindowControls />
      </div>
    </template>
    <template v-else-if="bookshelf.isEditing">
      <div
        class="flex min-w-0 items-center"
        :class="isNarrowShell ? 'shrink-0' : 'flex-1'"
      />
      <BookshelfToolbar
        class="min-w-0"
        :class="isNarrowShell ? 'flex-1' : 'w-[400px] max-w-full'"
        fill
      />
      <div
        class="flex h-full min-w-0 items-center justify-end [&_button]:text-foreground/55"
        :class="isNarrowShell ? 'shrink-0' : 'flex-1'"
      >
        <AppWindowControls />
      </div>
    </template>
    <template v-else>
    <div class="flex min-w-0 items-center justify-start">
      <div
        v-if="bookshelf.isMobileFolderBrowse"
        class="flex min-w-0 items-center"
        data-id="bookshelf-folder-browse"
      >
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          v-bind="noDragAttrs"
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
        :shell-width="props.shellWidth"
      />
    </div>
    <div
      class="min-w-0 text-sm font-medium"
      :class="isNarrowViewport ? 'w-0 overflow-hidden px-0' : 'px-2'"
      data-id="home-title"
    >
      {{ isNarrowViewport ? '' : t('bookshelf.title', 'Bookshelf') }}
    </div>
    <div
      class="flex h-full items-center justify-end gap-1"
      :class="isNativeShelfOs ? '[&_button]:text-foreground/55' : '[&_button]:text-foreground/80'"
    >
      <Button
        v-if="showShelfActions && showShelfTools"
        type="button"
        :size="shelfActionSize"
        variant="ghost"
        v-bind="noDragAttrs"
        data-id="bookshelf-import"
        :disabled="bookshelf.isImporting"
        :title="t('bookshelf.import', 'Import')"
        aria-haspopup="dialog"
        :aria-expanded="bookshelf.isImportPanelOpen"
        @click="bookshelf.openImportPanel()"
      >
        <Plus :class="shelfIconClass" :stroke-width="1.75" />
      </Button>
      <Button
        v-if="showShelfActions && showSearch"
        type="button"
        :size="shelfActionSize"
        variant="ghost"
        v-bind="noDragAttrs"
        data-id="bookshelf-search-toggle"
        :title="t('bookshelf.search', 'Search')"
        :aria-expanded="false"
        @click="openSearch"
      >
        <Search :class="shelfIconSmClass" />
      </Button>
      <Button
        v-if="showShelfActions && showShelfTools && !isNarrowViewport"
        type="button"
        :size="shelfActionSize"
        variant="ghost"
        v-bind="noDragAttrs"
        data-id="bookshelf-edit"
        :title="t('bookshelf.editSelect', 'Select · Edit')"
        @click="bookshelf.setEditing(true)"
      >
        <ListChecks :class="shelfIconSmClass" />
      </Button>
      <BookshelfMoreMenu
        v-if="showShelfActions && showShelfTools"
        :is-narrow-toolbar="isNarrowShell"
        :action-size="shelfActionSize"
      />
      <div
        v-if="showShelfActions && !isNarrowViewport && showShelfTools"
        class="mx-1 h-4 w-px shrink-0 bg-border"
        data-id="bookshelf-top-divider"
      />
      <Button
        v-if="showShelfActions && !isNarrowViewport"
        type="button"
        :size="shelfActionSize"
        variant="ghost"
        class="overflow-hidden"
        v-bind="noDragAttrs"
        data-id="toggle-account-drawer"
        :title="t('userCenter.home', 'My account')"
        :aria-expanded="homeShell.homeDrawer === 'account'"
        @click="homeShell.toggleAccountDrawer()"
      >
        <img
          v-if="hasUserFace"
          class="size-5 rounded-full object-cover"
          :src="currentUser?.userFace"
          alt=""
        >
        <UserRound
          v-else
          :class="[shelfIconSmClass, isLoggedIn() ? 'text-brand-primary' : '']"
        />
      </Button>
      <Button
        v-if="showShelfActions && !isNarrowViewport"
        type="button"
        :size="shelfActionSize"
        variant="ghost"
        v-bind="noDragAttrs"
        data-id="toggle-user-rail"
        :title="t('app.systemSettings', 'System settings')"
        :aria-expanded="homeShell.isRailVisible"
        @click="homeShell.toggleRail()"
      >
        <Settings :class="shelfIconSmClass" />
      </Button>
      <Button
        v-if="showShelfActions && !isNarrowViewport && canShowShelfFullscreen"
        type="button"
        :size="shelfActionSize"
        variant="ghost"
        v-bind="noDragAttrs"
        data-id="app-fullscreen"
        :aria-pressed="isFullscreen"
        :title="isFullscreen ? t('reader.exitFullscreen', 'Exit fullscreen') : t('reader.fullscreen', 'Fullscreen')"
        @click="toggleFullscreen"
      >
        <Minimize v-if="isFullscreen" :class="shelfIconSmClass" />
        <Maximize v-else :class="shelfIconSmClass" />
      </Button>
      <AppWindowControls />
    </div>
    </template>
    </div>
  </header>
</template>
