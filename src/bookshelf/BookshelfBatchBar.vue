<script setup lang="ts">
import { getHostContext } from '@/hostContext'
import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { FolderInput, FlagTriangleLeft, Trash2 } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { Button } from '@/components/ui/button'
import { useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'
import { DomNotifier } from '@/notifier/DomNotifier'
import MarkAsMenuContent from './MarkAsMenuContent.vue'
import StopSyncDialog from './StopSyncDialog.vue'
import { collectOfficialCloudTargets } from './syncStatus'
import { resourceKey, type BookshelfItem, type ManualReadStatus } from './types'
import { useBookshelfStore } from './useBookshelfStore'

const emit = defineEmits<{
  move: []
  delete: []
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const shelfPorts = () => toBookshelfPorts(getHostContext())
const notifier = new DomNotifier()
const isMarkOpen = ref(false)
const stopSyncTargets = ref<BookshelfItem[]>([])

useHistoryLayer(isMarkOpen, () => {
  isMarkOpen.value = false
})
useHistoryLayer(
  () => stopSyncTargets.value.length > 0,
  () => {
    stopSyncTargets.value = []
  },
)

const selectedResources = computed(() => {
  const selected = new Set(bookshelf.selectedIds)
  return bookshelf.resources.filter((item) => selected.has(resourceKey(item)))
})

watch(
  () => bookshelf.isEditing,
  (isEditing) => {
    if (!isEditing) {
      isMarkOpen.value = false
      stopSyncTargets.value = []
    }
  },
)

const onMarkSelectedReadStatus = async (status: ManualReadStatus) => {
  isMarkOpen.value = false
  const count = await bookshelf.markSelectedReadStatus(shelfPorts(), status)
  if (count > 0) {
    notifier.success(t(
      status === 'read' ? 'bookshelf.markedSelectedRead' : 'bookshelf.markedSelectedUnread',
      status === 'read' ? 'Marked {count} selected files as finished' : 'Marked {count} selected files as unread',
      { count },
    ))
  }
}

const onRequestDisableSync = async () => {
  const targets = await collectOfficialCloudTargets(
    selectedResources.value,
    (item) => bookshelf.loadFullResource(shelfPorts(), item),
  )
  if (targets.length === 0) {
    await onMarkSelectedAllowSync(false)
    return
  }
  isMarkOpen.value = false
  stopSyncTargets.value = targets
}

const onConfirmStopSync = async () => {
  stopSyncTargets.value = []
  await onMarkSelectedAllowSync(false)
}

const barRef = ref<HTMLElement | null>(null)
const measureEls: (HTMLElement | null)[] = [null, null, null]
const showIcons = ref(true)
const truncated = ref([false, false, false])
const actionButtonClass = 'w-full min-w-0 shrink overflow-hidden px-2.5'
let resizeObserver: ResizeObserver | undefined
let observedWidth = -1
let measureGeneration = 0

const moveLabel = computed(() => t('bookshelf.moveTo', 'Move to…'))
const markLabel = computed(() => t('bookshelf.markAs', 'Mark as…'))
const deleteLabel = computed(() => t('bookshelf.delete', 'Delete'))

const measureClass = (isTruncated: boolean) =>
  isTruncated
    ? 'inline-flex min-w-0 max-w-full items-center gap-1.5'
    : 'inline-flex w-max shrink-0 items-center gap-1.5 whitespace-nowrap'

const setMeasureEl = (index: number, el: unknown) => {
  measureEls[index] = el instanceof HTMLElement ? el : null
}

const measureRefAt = [
  (el: unknown) => setMeasureEl(0, el),
  (el: unknown) => setMeasureEl(1, el),
  (el: unknown) => setMeasureEl(2, el),
] as const

const availableWidth = (measure: HTMLElement) => {
  const button = measure.parentElement
  if (!(button instanceof HTMLElement)) return 0
  const style = getComputedStyle(button)
  return button.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
}

const labelOverflows = (measure: HTMLElement) => {
  const available = availableWidth(measure)
  return available > 0 && measure.scrollWidth > available + 1
}

const measureActions = async () => {
  const generation = ++measureGeneration
  showIcons.value = true
  truncated.value = [false, false, false]
  await nextTick()
  if (generation !== measureGeneration) return
  const nodes = measureEls.filter((el): el is HTMLElement => el instanceof HTMLElement)
  if (nodes.length < 3 || nodes.some((node) => availableWidth(node) <= 0)) return
  if (!nodes.some(labelOverflows)) return
  showIcons.value = false
  await nextTick()
  if (generation !== measureGeneration) return
  truncated.value = nodes.map(labelOverflows)
}

watch([moveLabel, markLabel, deleteLabel], () => {
  void measureActions()
})

onMounted(() => {
  void measureActions()
  const bar = barRef.value
  if (!bar || typeof ResizeObserver === 'undefined') return
  resizeObserver = new ResizeObserver((entries) => {
    const width = entries[0]?.contentRect.width ?? 0
    if (width === observedWidth) return
    observedWidth = width
    void measureActions()
  })
  resizeObserver.observe(bar)
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
})

const onMarkSelectedAllowSync = async (allowSync: boolean) => {
  isMarkOpen.value = false
  const result = await bookshelf.markSelectedAllowSync(shelfPorts(), allowSync)
  if (result.failed > 0) {
    notifier.error(t('bookshelf.doNotSyncFailed', 'Could not remove the cloud file. Please try again.'))
  }
  if (result.count > 0) {
    notifier.success(t(
      allowSync
        ? 'bookshelf.markedSelectedSync'
        : result.freedBytes > 0
          ? 'bookshelf.markedSelectedNoSyncFreed'
          : 'bookshelf.markedSelectedNoSync',
      allowSync
        ? 'Allowed {count} selected files to sync'
        : result.freedBytes > 0
          ? 'Set {count} selected files not to sync and freed {size}'
          : 'Set {count} selected files not to sync',
      { count: result.count, size: formatFileSize(result.freedBytes) },
    ))
  }
}
</script>

<template>
  <div
    class="bookshelf-batch-bar pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-3 pb-[calc(var(--safe-gutter)+var(--safe-b))] pt-2"
    data-id="bookshelf-batch-bar"
  >
    <div
      ref="barRef"
      class="bookshelf-chrome-glass-popover pointer-events-auto flex w-full max-w-sm items-center gap-2 rounded-full border border-border/50 px-2 py-3 text-popover-foreground shadow-[0_-8px_24px_rgba(0,0,0,0.12)]"
    >
      <div class="min-w-0 flex-1">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          data-id="bookshelf-move-to"
          :class="actionButtonClass"
          :title="moveLabel"
          :disabled="bookshelf.selectedCount === 0"
          @click="emit('move')"
        >
          <span :ref="measureRefAt[0]" :class="measureClass(truncated[0] ?? false)">
            <FolderInput v-if="showIcons" />
            <span :class="truncated[0] ? 'min-w-0 truncate' : ''">{{ moveLabel }}</span>
          </span>
        </Button>
      </div>
      <div class="min-w-0 flex-1">
        <PopoverRoot v-model:open="isMarkOpen">
          <PopoverTrigger as-child>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              data-id="bookshelf-mark"
              :class="actionButtonClass"
              :title="markLabel"
              :disabled="bookshelf.selectedCount === 0"
            >
              <span :ref="measureRefAt[1]" :class="measureClass(truncated[1] ?? false)">
                <FlagTriangleLeft v-if="showIcons" />
                <span :class="truncated[1] ? 'min-w-0 truncate' : ''">{{ markLabel }}</span>
              </span>
            </Button>
          </PopoverTrigger>
          <PopoverPortal>
            <PopoverContent
              side="top"
              align="center"
              :side-offset="8"
              class="z-50 min-w-52 rounded-md border bg-popover p-2 text-popover-foreground shadow-md"
              data-id="bookshelf-mark-menu"
            >
              <MarkAsMenuContent
                :resources="selectedResources"
                @mark-read-status="onMarkSelectedReadStatus"
                @set-allow-sync="onMarkSelectedAllowSync"
                @request-disable-sync="onRequestDisableSync"
              />
            </PopoverContent>
          </PopoverPortal>
        </PopoverRoot>
      </div>
      <div class="min-w-0 flex-1">
        <Button
          type="button"
          size="sm"
          variant="ghost"
          :class="[actionButtonClass, 'text-destructive hover:bg-destructive/10 hover:text-destructive']"
          data-id="bookshelf-batch-delete"
          :title="deleteLabel"
          :disabled="bookshelf.selectedCount === 0"
          @click="emit('delete')"
        >
          <span :ref="measureRefAt[2]" :class="measureClass(truncated[2] ?? false)">
            <Trash2 v-if="showIcons" />
            <span :class="truncated[2] ? 'min-w-0 truncate' : ''">{{ deleteLabel }}</span>
          </span>
        </Button>
      </div>
    </div>
  </div>
  <StopSyncDialog
    :resources="stopSyncTargets"
    @close="stopSyncTargets = []"
    @confirm="onConfirmStopSync"
  />
</template>

<style scoped>
.bookshelf-batch-bar {
  animation: bookshelf-batch-bar-up 0.24s cubic-bezier(0.4, 0, 0.2, 1);
}

@keyframes bookshelf-batch-bar-up {
  from {
    transform: translateY(100%);
    opacity: 0;
  }
}
</style>
