<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ChevronRight } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { asBookSyncScope } from '@/cloud/bookSyncScope'
import { resolveOverlayRoot, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { currentUser } from '@/user'
import { FOLDER_TREE_BREAKPOINT } from './bookshelfLayout'
import { computeBookshelfStats } from './bookshelfStats'
import type { BookshelfShelfFilter } from './types'
import { useBookshelfStore } from './useBookshelfStore'

const props = defineProps<{
  inMenu?: boolean
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const isStatusOpen = ref(false)
const maskRef = ref<HTMLButtonElement | null>(null)
const showStatusMask = computed(() => !props.inMenu && isStatusOpen.value)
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

useHistoryLayer(
  () => !props.inMenu && isStatusOpen.value,
  () => {
    isStatusOpen.value = false
  },
)

const bookSyncScope = computed(() => asBookSyncScope(currentUser.value?.bookSyncScope))
const stats = computed(() => computeBookshelfStats(bookshelf.resources, bookSyncScope.value))

const readItems = computed(() => [
  {
    id: 'total',
    status: 'all' as const,
    label: isNarrowViewport.value
      ? t('bookshelf.narrowStatTotalCount', 'Bookshelf {count}', { count: stats.value.total })
      : t('bookshelf.statTotalCount', 'All {count}', { count: stats.value.total }),
    title: t('bookshelf.statTotal', 'Documents'),
  },
  {
    id: 'reading',
    status: 'reading' as const,
    label: t('bookshelf.statReadingCount', 'Reading {count}', { count: stats.value.reading }),
    title: t('bookshelf.statReading', 'Reading'),
  },
  {
    id: 'unread',
    status: 'unread' as const,
    label: t('bookshelf.statUnreadCount', 'Unread {count}', { count: stats.value.unread }),
    title: t('bookshelf.statUnread', 'Unread'),
  },
  {
    id: 'read',
    status: 'read' as const,
    label: t('bookshelf.statReadCount', 'Finished {count}', { count: stats.value.read }),
    title: t('bookshelf.statRead', 'Finished'),
  },
])

const syncItems = computed(() => [
  {
    id: 'synced',
    status: 'synced' as const,
    label: t('bookshelf.statSyncedCount', 'Synced {count}', { count: stats.value.synced }),
    title: t('bookshelf.synced', 'Synced'),
  },
  {
    id: 'unsynced',
    status: 'unsynced' as const,
    label: t('bookshelf.statUnsyncedCount', 'Unsynced {count}', { count: stats.value.unsynced }),
    title: t('bookshelf.unsynced', 'Unsynced'),
  },
])

const recentCount = computed(
  () => bookshelf.resources.filter((item) => item.importDate != null).length,
)

const recentItem = computed(() => ({
  id: 'recent',
  status: 'recent' as const,
  label: t('bookshelf.recentImportsCount', 'Imported {count}', { count: recentCount.value }),
  title: t('bookshelf.recentImports', 'Imported'),
}))

const items = computed(() => [...readItems.value, ...syncItems.value, recentItem.value])

const currentItem = computed(
  () => items.value.find((item) => item.status === bookshelf.shelfFilter) ?? items.value[0],
)

const closeStatusMenu = () => {
  isStatusOpen.value = false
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

const onSelect = (status: BookshelfShelfFilter) => {
  bookshelf.setShelfFilter(status)
  closeStatusMenu()
}
</script>

<template>
  <div
    class="flex min-w-0 items-center justify-start gap-1 text-sm text-foreground/80"
    :class="props.inMenu ? 'w-full' : ''"
    data-id="bookshelf-stats"
  >
    <Teleport :to="resolveOverlayRoot()">
      <button
        v-if="showStatusMask"
        ref="maskRef"
        type="button"
        class="fixed inset-0 z-40 cursor-default border-0 bg-transparent p-0 outline-none focus-visible:outline-none"
        data-id="bookshelf-status-mask"
        :aria-label="t('reader.close', 'Close')"
        @click.stop.prevent="closeStatusMenu"
      />
    </Teleport>
    <PopoverRoot v-model:open="isStatusOpen">
      <PopoverTrigger as-child>
        <button
          class="inline-flex h-8 items-center gap-0.5 rounded-md ps-2 pe-1 tabular-nums hover:bg-accent hover:text-foreground"
          :class="props.inMenu ? 'w-full justify-between' : ''"
          type="button"
          data-id="bookshelf-stat-current"
          :title="currentItem.title"
          :aria-expanded="isStatusOpen"
        >
          <span class="shelf-status relative inline-grid h-full items-center overflow-hidden">
            <Transition name="shelf-status">
              <span
                :key="currentItem.status"
                class="col-start-1 row-start-1 flex h-full items-center whitespace-nowrap"
                :class="currentItem.status === 'all' ? '' : 'font-semibold text-brand-primary'"
              >
                {{ currentItem.label }}
              </span>
            </Transition>
          </span>
          <ChevronRight class="size-3.5 text-muted-foreground/50 rtl:-scale-x-100" />
        </button>
      </PopoverTrigger>
      <PopoverPortal>
        <PopoverContent
          align="start"
          :side-offset="6"
          class="z-50 w-max min-w-40 rounded-md border bg-popover px-3 py-2 flex flex-col gap-1 text-popover-foreground shadow-md"
          data-id="bookshelf-status-menu"
          @pointer-down-outside="onPointerDownOutside"
          @focus-outside="onPointerDownOutside"
        >
          <button
            v-for="item in readItems"
            :key="item.id"
            class="flex h-8 w-full items-center whitespace-nowrap rounded-md px-2 text-start text-sm tabular-nums hover:bg-accent"
            :class="bookshelf.shelfFilter === item.status ? 'bg-accent text-primary' : ''"
            type="button"
            :data-id="`bookshelf-status-${item.status}`"
            @click="onSelect(item.status)"
          >
            {{ item.label }}
          </button>
          <div
            class="my-1 h-px bg-border"
            role="separator"
          />
          <button
            v-for="item in syncItems"
            :key="item.id"
            class="flex h-8 w-full items-center whitespace-nowrap rounded-md px-2 text-start text-sm tabular-nums hover:bg-accent"
            :class="bookshelf.shelfFilter === item.status ? 'bg-accent text-primary' : ''"
            type="button"
            :data-id="`bookshelf-status-${item.status}`"
            @click="onSelect(item.status)"
          >
            {{ item.label }}
          </button>
          <div
            class="my-1 h-px bg-border"
            role="separator"
          />
          <button
            class="flex h-8 w-full items-center whitespace-nowrap rounded-md px-2 text-start text-sm tabular-nums hover:bg-accent"
            :class="bookshelf.shelfFilter === 'recent' ? 'bg-accent text-primary' : ''"
            type="button"
            data-id="bookshelf-status-recent"
            @click="onSelect('recent')"
          >
            {{ recentItem.label }}
          </button>
        </PopoverContent>
      </PopoverPortal>
    </PopoverRoot>
  </div>
</template>

<style scoped>
.shelf-status-enter-active,
.shelf-status-leave-active {
  transition: transform 450ms ease;
}

.shelf-status-enter-from {
  transform: translateY(100%);
}

.shelf-status-leave-to {
  transform: translateY(-100%);
}

.shelf-status-leave-active {
  position: absolute;
  inset: 0;
}

@media (prefers-reduced-motion: reduce) {
  .shelf-status-enter-active,
  .shelf-status-leave-active {
    transition: none;
  }

  .shelf-status-enter-from,
  .shelf-status-leave-to {
    transform: none;
  }
}
</style>
