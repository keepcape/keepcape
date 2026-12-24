<script setup lang="ts">
import { computed } from 'vue'
import { CircleCheckBig, Cloud, CloudOff, SquareOff } from '@lucide/vue'
import { isBookInSyncSet, type BookSyncScope } from '@/cloud'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { deriveReadStatus } from '@/bookshelf/readStatus'
import type { BookshelfItem, ManualReadStatus } from '@/bookshelf/types'

const props = withDefaults(
  defineProps<{
    resources: BookshelfItem[]
    itemClass?: string
  }>(),
  {
    itemClass: 'flex w-full items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-accent whitespace-nowrap',
  },
)

const emit = defineEmits<{
  markReadStatus: [status: ManualReadStatus]
  setAllowSync: [allowSync: boolean]
  requestDisableSync: []
}>()

const { t } = useLocale()

const bookSyncScope = computed((): BookSyncScope => {
  if (!hasHostContext()) {
    return 'all'
  }
  return getHostContext().cloudSyncSettings.bookSyncScope
})

const isInSyncSet = (resource: BookshelfItem) =>
  isBookInSyncSet(resource.allowSync, bookSyncScope.value)

const canMarkRead = computed(() =>
  props.resources.some((item) => deriveReadStatus(item) !== 'read'),
)

const canMarkUnread = computed(() =>
  props.resources.some((item) => deriveReadStatus(item) !== 'unread'),
)

const canEnableSync = computed(() => props.resources.some((item) => !isInSyncSet(item)))

const canDisableSync = computed(() => props.resources.some((item) => isInSyncSet(item)))
</script>

<template>
  <div class="flex flex-col gap-1">
    <p class="px-2 pt-1 text-xs text-muted-foreground">
        {{ t('bookshelf.readStatus', 'Reading status') }}
      </p>
      <button
        v-if="canMarkRead"
        :class="itemClass"
        type="button"
        data-id="bookshelf-mark-read"
        @click="emit('markReadStatus', 'read')"
      >
        <CircleCheckBig class="size-4 text-muted-foreground" />
        {{ t('bookshelf.markAsRead', 'Mark as read') }}
      </button>
      <button
        v-if="canMarkUnread"
        :class="itemClass"
        type="button"
        data-id="bookshelf-mark-unread"
        @click="emit('markReadStatus', 'unread')"
      >
        <SquareOff class="size-4 text-muted-foreground" />
        {{ t('bookshelf.markAsUnread', 'Mark as unread') }}
      </button>
      <p class="px-2 pt-2 text-xs text-muted-foreground">
        {{ t('bookshelf.syncSettings', 'Sync settings') }}
      </p>
      <button
        v-if="canEnableSync"
        :class="itemClass"
        type="button"
        data-id="bookshelf-mark-sync"
        @click="emit('setAllowSync', true)"
      >
        <Cloud class="size-4 text-muted-foreground" />
        {{ t('bookshelf.syncThisDocument', 'Sync this document') }}
      </button>
      <button
        v-if="canDisableSync"
        :class="itemClass"
        type="button"
        data-id="bookshelf-mark-no-sync"
        @click="emit('requestDisableSync')"
      >
        <CloudOff class="size-4 text-muted-foreground" />
        {{ t('bookshelf.doNotSyncThisDocument', "Don't sync this document") }}
      </button>
  </div>
</template>
