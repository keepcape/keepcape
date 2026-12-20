<script setup lang="ts">
import { getExtension } from '@foxycape/core/kernal/common/path'
import { Columns2, FileText, LibraryBig, Plus, X } from '@lucide/vue'
import { computed, onBeforeUnmount, ref } from 'vue'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useUiTextDirection } from '@/components/reader-chrome/textDirection'
import { useAdaptiveChrome, useAppWindowControls, useHistoryLayer } from '@/composables'
import { formatCatalogTabIcon } from '@/mediaTypes/formatCatalog'
import { getHostContext, hasHostContext, joinHostAssetUrl } from '@/hostContext'
import { useLocale } from '@/i18n'
import { useWorkspaceStore } from '@/stores'
import type { TabContent, WorkspaceColumn } from '@/tabs'
import { migratePrefKey } from '@/lib/prefKeys'
import { getTabSidebarWidth } from './tabSidebar'
import { sidebarMeetsCaption } from '@/window/captionSide'

const CLOSE_SECTION_TIP_KEY = migratePrefKey(
  'foxycape.workspace.closeSectionTipSeen',
  'keepcape.workspace.closeSectionTipSeen',
)

const props = defineProps<{
  column: WorkspaceColumn
  tabs: TabContent[]
  isNarrow?: boolean
}>()

const { t } = useLocale()
const { isCoarsePointer } = useAdaptiveChrome()
const { needsCaptionInset, captionSide } = useAppWindowControls(
  hasHostContext()
    ? { appWindow: getHostContext().appWindow, device: getHostContext().device }
    : undefined,
)
const uiDir = useUiTextDirection()
const workspace = useWorkspaceStore()
const showCloseTip = ref(false)
const isShowSidebar = computed(() => workspace.isSidebarOpen(props.column.id))
const closeSidebar = () => {
  workspace.closeSidebar(props.column.id)
}
const showTrafficLightInset = computed(
  () =>
    needsCaptionInset.value &&
    isShowSidebar.value &&
    sidebarMeetsCaption(
      props.column.id,
      workspace.columns.map((column) => column.id),
      captionSide.value,
      uiDir.value,
    ),
)
const sidebarWidth = computed(() => getTabSidebarWidth(isShowSidebar.value))

const hasSeenCloseTip = () => {
  try {
    return localStorage.getItem(CLOSE_SECTION_TIP_KEY) === '1'
  } catch {
    return false
  }
}

const markCloseTipSeen = () => {
  try {
    localStorage.setItem(CLOSE_SECTION_TIP_KEY, '1')
  } catch {
    /* ignore quota */
  }
}

const coverUrlMap = new Map<ArrayBuffer, string>()

const getSourceFileName = (url: unknown) => {
  if (typeof url === 'string' && url.length > 0) {
    return url
  }
  if (typeof File !== 'undefined' && url instanceof File) {
    return url.name
  }
  if (typeof FileSystemFileHandle !== 'undefined' && url instanceof FileSystemFileHandle) {
    return url.name
  }
  return ''
}

const getCoverSrc = (tab: TabContent) => {
  if (!tab.cover) {
    return ''
  }
  if (typeof tab.cover === 'string') {
    return tab.cover
  }
  const cached = coverUrlMap.get(tab.cover)
  if (cached) {
    return cached
  }
  const coverUrl = URL.createObjectURL(new Blob([tab.cover], { type: 'image/jpeg' }))
  coverUrlMap.set(tab.cover, coverUrl)
  return coverUrl
}

const tabExtension = (tab: TabContent) => {
  const stored = tab.payload?.extension?.trim()
  if (stored) {
    return stored
  }
  const fileName = tab.payload?.fileName?.trim()
  const sourceName = fileName || getSourceFileName(tab.url)
  if (!sourceName) {
    return ''
  }
  return getExtension(sourceName, true) || ''
}

const getFormatIconSrc = (tab: TabContent) => {
  const extension = tabExtension(tab)
  if (!extension) {
    return ''
  }
  const iconPath = formatCatalogTabIcon(extension)
  return iconPath ? joinHostAssetUrl(iconPath) : ''
}

const iconSrcByTabId = computed(() => {
  const next: Record<string, string> = {}
  for (const tab of props.tabs) {
    const src = getCoverSrc(tab) || getFormatIconSrc(tab)
    if (src) {
      next[tab.id] = src
    }
  }
  return next
})

onBeforeUnmount(() => {
  for (const coverUrl of coverUrlMap.values()) {
    URL.revokeObjectURL(coverUrl)
  }
  coverUrlMap.clear()
})

const getTitle = (tab: TabContent) => {
  return tab.title || t('tabs.untitled', 'Untitled')
}

const activateTab = (tabId: string) => {
  workspace.setActiveTab(props.column.id, tabId)
  closeSidebar()
}

const openBookshelf = () => {
  closeSidebar()
  workspace.showBookshelf()
}

const addTab = () => {
  closeSidebar()
  workspace.addTab(props.column.id)
}

const addColumn = () => {
  closeSidebar()
  workspace.addColumn(props.column.id)
}

const closeSection = () => {
  closeSidebar()
  if (!hasSeenCloseTip()) {
    showCloseTip.value = true
    return
  }
  workspace.closeSection(props.column.id)
}

const dismissCloseTip = () => {
  showCloseTip.value = false
}

const confirmCloseSection = () => {
  markCloseTipSeen()
  showCloseTip.value = false
  workspace.closeSection(props.column.id)
}

useHistoryLayer(isShowSidebar, closeSidebar)
useHistoryLayer(showCloseTip, dismissCloseTip)
</script>

<template>
  <button
    v-if="isShowSidebar"
    type="button"
    class="absolute inset-0 z-40 bg-transparent"
    data-id="tab-sidebar-backdrop"
    :aria-label="t('tabs.hideSidebar', 'Hide sidebar')"
    @pointerdown.stop
    @click.stop="closeSidebar"
  />
  <aside
    :id="`tab-sidebar-${column.id}`"
    class="absolute inset-y-0 start-0 z-50 flex h-full flex-col overflow-hidden bg-background pb-safe-b transition-[width] duration-200"
    :class="[
      isShowSidebar ? 'border-e shadow-lg ps-safe-l' : 'pointer-events-none',
      showTrafficLightInset ? 'pt-[calc(2rem+var(--safe-t))]' : 'pt-safe-t',
    ]"
    :style="{ width: sidebarWidth }"
    :aria-hidden="!isShowSidebar"
    data-id="tab-sidebar"
  >
    <div
      class="thin-scrollbar flex min-h-0 flex-1 flex-col items-center gap-1 overflow-x-hidden overflow-y-auto py-1"
      role="tablist"
    >
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="group relative flex size-10 shrink-0 items-center justify-center rounded-md text-xs"
        :class="
          tab.id === column.activeTabId
            ? 'bg-accent text-accent-foreground'
            : 'text-muted-foreground hover:bg-accent/60'
        "
        :aria-selected="tab.id === column.activeTabId"
        :data-id="`tab-${tab.id}`"
        :title="getTitle(tab)"
        @click="activateTab(tab.id)"
      >
        <img
          v-if="iconSrcByTabId[tab.id]"
          :src="iconSrcByTabId[tab.id]"
          alt=""
          class="tab-menu-image h-full w-full object-contain"
        >
        <FileText
          v-else
          class="size-5"
          stroke-width="1.75"
        />
        <span class="sr-only">{{ getTitle(tab) }}</span>
        <span
          class="absolute end-0 top-0 hidden size-3.5 items-center justify-center rounded-full bg-primary text-primary-foreground group-hover:flex"
          data-id="close-tab"
          @click.stop="workspace.closeTab(column.id, tab.id)"
        >
          <X class="size-2.5" />
        </span>
      </button>
    </div>
    <div class="flex shrink-0 flex-col items-center gap-3 border-t py-3">
      <!-- <Button
        size="icon-sm"
        variant="ghost"
        type="button"
        data-id="open-bookshelf"
        :title="t('bookshelf.backToShelf', 'Back to shelf')"
        @click="openBookshelf"
      >
        <LibraryBig  />
      </Button> -->
      <Button
        size="icon-sm"
        variant="ghost"
        type="button"
        data-id="add-tab"
        :title="t('tabs.add', 'New tab')"
        @click="addTab"
      >
        <Plus />
      </Button>
      <Button
        v-if="!isNarrow"
        size="icon-sm"
        variant="ghost"
        type="button"
        data-id="add-column"
        :title="t('tabs.addColumn', 'New column')"
        @click="addColumn"
      >
        <Columns2 />
      </Button>
      <!--
      <PopoverRoot v-if="canPatchSettings" v-model:open="isSettingsOpen">
        <PopoverTrigger as-child>
          <Button
            size="icon-sm"
            variant="ghost"
            type="button"
            data-id="tab-settings"
            :title="t('tabs.settings', 'Tab settings')"
          >
            <Settings />
          </Button>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            align="start"
            side="right"
            :side-offset="6"
            class="z-50 w-48 rounded-md border bg-popover p-3 text-popover-foreground shadow-md"
            :data-id="`tab-settings-popover-${column.id}`"
          >
            <SettingSwitch
              :model-value="settings.hideTabStrip"
              :label="t('tabs.hideTabStrip', 'Hide tab strip')"
              @update:model-value="onHideTabStripChange"
            />
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>
      -->
      <Button
        size="icon-sm"
        variant="ghost"
        type="button"
        data-id="close-section"
        :title="t('tabs.closeSection', 'Close tab group')"
        @click="closeSection"
      >
        <X />
      </Button>
    </div>
    <AppModal
      :open="showCloseTip"
      overlay-id="close-section-tip"
      panel-class="w-[min(360px,100%)]"
      @close="dismissCloseTip"
    >
      <p class="text-sm leading-6">
        {{ t('tabs.closeSectionTip', 'Closing this group will close all books in it.') }}
      </p>
      <div class="mt-4 flex justify-end">
        <Button
          type="button"
          :class="isCoarsePointer ? 'min-h-11' : ''"
          data-id="close-section-tip-got-it"
          @click="confirmCloseSection"
        >
          {{ t('userCenter.changelogGotIt', 'Got it') }}
        </Button>
      </div>
    </AppModal>
  </aside>
</template>
