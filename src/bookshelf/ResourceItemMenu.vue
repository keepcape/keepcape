<script setup lang="ts">
import { getHostContext } from '@/hostContext'
import { toBookshelfPorts } from '@/bookshelf/IBookshelfPorts'
import { computed, ref, watch } from 'vue'
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { ChevronLeft, ChevronRight, FlagTriangleLeft, FolderInput, Info, Image, Pencil, ListChecks, Trash2 } from '@lucide/vue'
import { useHistoryLayer } from '@/composables'
import { DomNotifier } from '@/notifier/DomNotifier'
import { useLocale } from '@/i18n'
import MarkAsMenuContent from './MarkAsMenuContent.vue'
import type { BookshelfItem, ManualReadStatus } from './types'
import { hasOfficialCloudFile } from './syncStatus'
import { useBookshelfStore } from './useBookshelfStore'

const props = withDefaults(
  defineProps<{
    resource: BookshelfItem
    layout?: 'menu' | 'sheet'
  }>(),
  {
    layout: 'menu',
  },
)

const emit = defineEmits<{
  close: []
  detail: []
  edit: []
  move: []
  delete: []
  confirmNoSync: []
  panelChange: [panel: 'root' | 'mark']
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const shelfPorts = () => toBookshelfPorts(getHostContext())
const coverInputRef = ref<HTMLInputElement | null>(null)
const isCoverBusy = ref(false)
const menuPanel = ref<'root' | 'mark'>('root')
const notifier = new DomNotifier()

watch(menuPanel, (panel) => {
  emit('panelChange', panel)
}, { immediate: true })

const isSheet = computed(() => props.layout === 'sheet')
const itemClass = computed(() =>
  isSheet.value
    ? 'flex w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-sm hover:bg-accent'
    : 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-accent',
)

const close = () => {
  menuPanel.value = 'root'
  emit('close')
}

useHistoryLayer(
  () => menuPanel.value === 'mark',
  () => {
    menuPanel.value = 'root'
  },
)

const onDetail = () => {
  emit('detail')
  if (!isSheet.value) {
    close()
  }
}

const onMultiSelect = () => {
  const resource = props.resource
  close()
  bookshelf.setEditing(true)
  if (!bookshelf.isSelected(resource)) {
    bookshelf.toggleSelected(resource)
  }
}

const markResources = computed(() => [props.resource])

const onEdit = () => {
  emit('edit')
  close()
}

const onMove = () => {
  emit('move')
  close()
}

const onMarkReadStatus = async (status: ManualReadStatus) => {
  await bookshelf.setResourceManualReadStatus(shelfPorts(), props.resource, status)
  close()
}

const onSetAllowSync = async (allowSync: boolean) => {
  const result = await bookshelf.setResourceAllowSync(shelfPorts(), props.resource, allowSync)
  if (!result.ok) {
    notifier.error(t('bookshelf.doNotSyncFailed', 'Could not remove the cloud file. Please try again.'))
    return
  }
  if (result.freedBytes > 0) {
    notifier.success(t(
      'bookshelf.doNotSyncFreed',
      'Stopped syncing and freed {size}',
      { size: formatFileSize(result.freedBytes) },
    ))
  }
  close()
}

const onPickCover = () => {
  coverInputRef.value?.click()
}

const onCoverFile = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) {
    return
  }
  isCoverBusy.value = true
  try {
    const ok = await bookshelf.setCustomCover(shelfPorts(), props.resource, file)
    if (!ok) {
      notifier.error(t('bookshelf.coverTypeError', 'Only jpg, png, and bmp are supported'))
      return
    }
    close()
  } finally {
    isCoverBusy.value = false
  }
}

const onRequestDisableSync = async () => {
  const full = (await bookshelf.loadFullResource(shelfPorts(), props.resource)) ?? props.resource
  if (hasOfficialCloudFile(full)) {
    emit('confirmNoSync')
    return
  }
  await onSetAllowSync(false)
}

const onDelete = () => {
  emit('delete')
  close()
}
</script>

<template>
  <div
    class="flex flex-col gap-1"
    :data-id="`resource-item-menu-${resource.id}`"
  >
    <template v-if="menuPanel === 'mark'">
      <button
        :class="itemClass"
        type="button"
        data-id="resource-item-menu-mark-back"
        @click.stop="menuPanel = 'root'"
      >
        <ChevronLeft class="size-3.5 text-muted-foreground rtl:-scale-x-100" />
        {{ t('bookshelf.markAs', 'Mark as…') }}
      </button>
      <MarkAsMenuContent
        :resources="markResources"
        :item-class="itemClass"
        @mark-read-status="onMarkReadStatus"
        @set-allow-sync="onSetAllowSync"
        @request-disable-sync="onRequestDisableSync"
      />
    </template>
    <template v-else>
      <button
        :class="itemClass"
        type="button"
        data-id="resource-item-menu-detail"
        @click.stop="onDetail"
      >
        <Info class="size-4 text-muted-foreground" />
        {{ t('bookshelf.detail', 'Details') }}
      </button>
      <!-- <button
        :class="itemClass"
        type="button"
        data-id="resource-item-menu-multi-select"
        @click.stop="onMultiSelect"
      >
        <ListChecks class="size-4 text-muted-foreground" />
        {{ t('bookshelf.edit', 'Select') }}
      </button>
      <button
        :class="itemClass"
        type="button"
        :disabled="isCoverBusy"
        data-id="resource-item-menu-change-cover"
        @click.stop="onPickCover"
      >
        <Image class="size-4 text-muted-foreground" />
        {{ t('bookshelf.changeCover', 'Change cover') }}
      </button>
      <button
        :class="itemClass"
        type="button"
        data-id="resource-item-menu-edit"
        @click.stop="onEdit"
      >
        <Pencil class="size-4 text-muted-foreground" />
        {{ t('bookshelf.editBook', 'Edit') }}
      </button> -->
      <button
        :class="itemClass"
        type="button"
        data-id="resource-item-menu-move"
        @click.stop="onMove"
      >
        <FolderInput class="size-4 text-muted-foreground" />
        {{ t('bookshelf.moveTo', 'Move to…') }}
      </button>
      <button
        :class="itemClass"
        type="button"
        data-id="resource-item-menu-mark-as"
        @click.stop="menuPanel = 'mark'"
      >
        <FlagTriangleLeft class="size-4 text-muted-foreground" />
        {{ t('bookshelf.markAs', 'Mark as…') }}
        <ChevronRight class="ms-auto size-3.5 text-muted-foreground rtl:-scale-x-100" />
      </button>
      <div
        v-if="!isSheet"
        class="my-1 h-px bg-border"
      />
      <button
        :class="itemClass"
        type="button"
        data-id="resource-item-menu-delete"
        @click.stop="onDelete"
      >
        <Trash2 class="size-4 text-muted-foreground" />
        {{ t('bookshelf.delete', 'Delete') }}
      </button>
    </template>
    <input
      ref="coverInputRef"
      class="hidden"
      type="file"
      accept=".png,.jpg,.jpeg,.bmp"
      data-id="resource-item-menu-cover-input"
      @change="onCoverFile"
    >
  </div>
</template>
