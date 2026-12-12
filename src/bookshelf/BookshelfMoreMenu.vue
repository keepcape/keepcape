<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, Settings2 } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { useHistoryLayer, resolveOverlayRoot, useDismissOnOutside } from '@/composables'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useHomeShellStore, useWorkspaceStore } from '@/stores'
import { FOLDER_TREE_BREAKPOINT } from './bookshelfLayout'
import BookshelfSettingsPanel from './BookshelfSettingsPanel.vue'
import type { BookshelfSortField } from './types'
import { useBookshelfStore } from './useBookshelfStore'

const props = withDefaults(
  defineProps<{
    isNarrowToolbar: boolean
    shellWidth?: number
    showSystemSettings?: boolean
    actionSize?: 'icon-sm' | 'icon-lg'
  }>(),
  {
    shellWidth: 0,
    showSystemSettings: true,
    actionSize: 'icon-sm',
  },
)

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const homeShell = useHomeShellStore()
const workspace = useWorkspaceStore()
const isMoreOpen = ref(false)
const morePanel = ref<'root' | 'sort'>('root')
const moreTriggerEl = ref<HTMLElement | null>(null)
const moreMenuEl = ref<HTMLElement | null>(null)
const maskRef = ref<HTMLButtonElement | null>(null)
const moreItemClass =
  'flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-accent'

const closeMoreMenu = () => {
  isMoreOpen.value = false
}

const isMaskEvent = (event: Event) => {
  const original =
    event instanceof CustomEvent
      ? ((event.detail as { originalEvent?: Event } | undefined)?.originalEvent ?? event)
      : event
  const target = original.target
  return target instanceof Node && !!maskRef.value && maskRef.value.contains(target)
}

const onPointerDownOutside = (event: Event) => {
  if (isMaskEvent(event)) {
    event.preventDefault()
  }
}

const sortFields = computed(() => [
  { value: 'lastReadDate' as const, label: t('bookshelf.sortLastReadDate', 'Last read') },
  { value: 'importDate' as const, label: t('bookshelf.sortImportDate', 'Imported') },
  { value: 'progress' as const, label: t('bookshelf.sortProgress', 'Progress') },
  { value: 'fileName' as const, label: t('bookshelf.sortFileName', 'File name') },
  { value: 'title' as const, label: t('bookshelf.sortTitle', 'Title') },
])

const currentSortLabel = computed(
  () =>
    sortFields.value.find((field) => field.value === bookshelf.sortField)?.label
    ?? t('bookshelf.sortLastReadDate', 'Last read'),
)

watch(isMoreOpen, (isOpen) => {
  if (!isOpen) {
    morePanel.value = 'root'
  }
})

watch(
  () => workspace.view,
  (view) => {
    if (view !== 'home') {
      closeMoreMenu()
    }
  },
)

useDismissOnOutside({
  isOpen: isMoreOpen,
  getRoots: () => [
    moreTriggerEl.value,
    moreMenuEl.value,
    maskRef.value,
    document.querySelector<HTMLElement>('[data-id="bookshelf-more"]'),
    document.querySelector<HTMLElement>('[data-id="bookshelf-more-menu"]'),
    document.querySelector<HTMLElement>('[data-id="bookshelf-more-mask"]'),
    document.querySelector<HTMLElement>('[data-id="bookshelf-status-menu"]'),
  ],
  onDismiss: closeMoreMenu,
})

useHistoryLayer(isMoreOpen, closeMoreMenu)
useHistoryLayer(
  () => morePanel.value === 'sort',
  () => {
    morePanel.value = 'root'
  },
)

const canShowInlineTree = computed(() => props.shellWidth >= FOLDER_TREE_BREAKPOINT)
const isFoldersOpen = computed(() =>
  canShowInlineTree.value ? bookshelf.isFolderDrawerOpen : bookshelf.isMobileFolderSheetOpen,
)
const hasShelf = computed(() => !bookshelf.isInitialLoading && bookshelf.resources.length > 0)

const onStartEdit = () => {
  closeMoreMenu()
  bookshelf.setEditing(true)
}

const onOpenFolders = () => {
  closeMoreMenu()
  if (canShowInlineTree.value) {
    bookshelf.setFolderDrawerOpen(!bookshelf.isFolderDrawerOpen)
    return
  }
  bookshelf.setMobileFolderSheetOpen(!bookshelf.isMobileFolderSheetOpen)
}

const onOpenSystemSettings = () => {
  closeMoreMenu()
  homeShell.toggleRail()
}

const onSort = (field: BookshelfSortField) => {
  bookshelf.changeSort(field)
}
</script>

<template>
  <Teleport :to="resolveOverlayRoot()">
    <button
      v-if="isMoreOpen"
      ref="maskRef"
      type="button"
      class="fixed inset-0 z-40 cursor-default border-0 bg-transparent p-0 outline-none focus-visible:outline-none"
      data-id="bookshelf-more-mask"
      :aria-label="t('reader.close', 'Close')"
      @click.stop.prevent="closeMoreMenu"
    />
  </Teleport>
  <PopoverRoot v-model:open="isMoreOpen">
    <PopoverTrigger as-child>
      <Button
        ref="moreTriggerEl"
        type="button"
        :size="props.actionSize"
        variant="ghost"
        data-id="bookshelf-more"
        :class="props.isNarrowToolbar ? '' : 'ms-0'"
        :title="t('bookshelf.more', 'More')"
        :aria-expanded="isMoreOpen"
      >
        <Settings2 :class="props.actionSize === 'icon-lg' ? 'size-4.5' : 'size-4'" />
      </Button>
    </PopoverTrigger>
    <PopoverPortal>
      <PopoverContent
        ref="moreMenuEl"
        align="end"
        :side-offset="6"
        :class="[
          'z-50 max-h-[calc(100vh-6rem)] min-w-60 max-w-[min(16rem,90vw)] gap-1 overflow-y-auto overscroll-contain rounded-md border bg-popover px-3 py-4 text-popover-foreground shadow-md',
          THIN_SCROLLBAR_CLASS,
        ]"
        data-id="bookshelf-more-menu"
        @pointer-down-outside="onPointerDownOutside"
        @focus-outside="onPointerDownOutside"
      >
        <div v-if="morePanel === 'root'" class="flex flex-col gap-1">
          <template v-if="hasShelf">
            <button
              :class="moreItemClass"
              type="button"
              data-id="bookshelf-folder-menu"
              :aria-pressed="isFoldersOpen"
              @click="onOpenFolders"
            >
              <span>{{ t('bookshelf.folders', 'Folders') }}</span>
              <Check
                v-if="isFoldersOpen"
                class="ms-auto size-3.5 shrink-0 text-primary"
                :stroke-width="2.75"
                data-id="bookshelf-folder-menu-check"
              />
            </button>
            <button
              :class="moreItemClass"
              type="button"
              data-id="bookshelf-edit"
              @click="onStartEdit"
            >
              {{ t('bookshelf.editSelect', 'Select · Edit') }}
            </button>
            <button
              :class="moreItemClass"
              type="button"
              data-id="bookshelf-sort"
              @click="morePanel = 'sort'"
            >
              <span>{{ t('bookshelf.sort', 'Sort') }}</span>
              <span
                class="ms-auto flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
                data-id="bookshelf-sort-current"
              >
                <span class="truncate">{{ currentSortLabel }}</span>
                <ArrowDown
                  v-if="bookshelf.sortType === 'desc'"
                  class="size-3.5 shrink-0"
                />
                <ArrowUp
                  v-else
                  class="size-3.5 shrink-0"
                />
              </span>
              <ChevronRight class="size-3.5 shrink-0 text-muted-foreground rtl:-scale-x-100" />
            </button>
          </template>
          <template v-if="hasShelf">
            <div class="my-1 border-t" />
            <BookshelfSettingsPanel :is-narrow-toolbar="props.isNarrowToolbar" />
          </template>
          <template v-if="props.showSystemSettings">
            <div v-if="hasShelf" class="my-1 border-t" />
            <button
              :class="moreItemClass"
              type="button"
              data-id="toggle-user-rail"
              :aria-expanded="homeShell.isRailVisible"
              @click="onOpenSystemSettings"
            >
              {{ t('app.systemSettings', 'System settings') }}
            </button>
          </template>
        </div>
        <template v-else-if="morePanel === 'sort'">
          <button
            :class="moreItemClass"
            type="button"
            data-id="bookshelf-sort-back"
            @click="morePanel = 'root'"
          >
            <ChevronLeft class="size-3.5 text-muted-foreground rtl:-scale-x-100" />
            {{ t('bookshelf.sort', 'Sort') }}
          </button>
          <div data-id="bookshelf-sort-menu">
            <button
              v-for="field in sortFields"
              :key="field.value"
              class="flex w-full items-center justify-between gap-3 rounded px-2 py-1.5 text-start text-sm hover:bg-accent"
              :class="bookshelf.sortField === field.value ? 'text-primary' : ''"
              type="button"
              :data-id="`bookshelf-sort-${field.value}`"
              @click="onSort(field.value)"
            >
              <span>{{ field.label }}</span>
              <span class="flex items-center">
                <ArrowDown
                  class="size-3.5"
                  :class="
                    bookshelf.sortField === field.value && bookshelf.sortType === 'desc'
                      ? 'text-primary'
                      : 'text-muted-foreground/50'
                  "
                />
                <ArrowUp
                  class="size-3.5"
                  :class="
                    bookshelf.sortField === field.value && bookshelf.sortType === 'asc'
                      ? 'text-primary'
                      : 'text-muted-foreground/50'
                  "
                />
              </span>
            </button>
          </div>
        </template>
      </PopoverContent>
    </PopoverPortal>
  </PopoverRoot>
</template>
