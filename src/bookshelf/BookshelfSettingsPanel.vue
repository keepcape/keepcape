<script setup lang="ts">
import { computed } from 'vue'
import { ChevronLeft } from '@lucide/vue'
import { SettingSelect } from '@/components/ui/setting-select'
import SettingSwitch from '@/components/reader-chrome/settings/SettingSwitch.vue'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useBookshelfStore } from './useBookshelfStore'

const props = defineProps<{
  itemClass: string
  isNarrowToolbar?: boolean
}>()

const emit = defineEmits<{
  back: []
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()

const displayModeOptions = computed(() => [
  { value: 'grid', label: t('bookshelf.gridView', 'Grid') },
  { value: 'list', label: t('bookshelf.listView', 'List') },
])

const displayModeModel = computed({
  get: () => bookshelf.displayMode,
  set: (value: string) => bookshelf.setDisplayMode(value === 'list' ? 'list' : 'grid'),
})

const showSyncBadgeModel = computed({
  get: () => bookshelf.showSyncBadge,
  set: (value: boolean) => bookshelf.setShowSyncBadge(value),
})

const listMultiColumnModel = computed({
  get: () => bookshelf.listMultiColumn,
  set: (value: boolean) => bookshelf.setListMultiColumn(value),
})

const showContinueReadingModel = computed({
  get: () => bookshelf.showContinueReading,
  set: (value: boolean) => bookshelf.setShowContinueReading(value),
})

const isListDisplay = computed(() => displayModeModel.value === 'list')
</script>

<template>
  <div class="flex max-h-[calc(100vh-10rem)] flex-col overflow-hidden">
    <button
      :class="props.itemClass"
      class="shrink-0"
      type="button"
      data-id="bookshelf-settings-back"
      @click="emit('back')"
    >
      <ChevronLeft class="size-3.5 text-muted-foreground rtl:-scale-x-100" />
      {{ t('bookshelf.settings', 'Settings') }}
    </button>
    <div
      :class="['min-h-0 flex-1 overflow-y-auto overscroll-contain pb-1', THIN_SCROLLBAR_CLASS]"
      data-id="bookshelf-settings-panel"
    >
      <SettingSelect
        v-model="displayModeModel"
        dense
        :label="t('bookshelf.displayMode', 'Document layout')"
        :options="displayModeOptions"
      />
      <SettingSwitch
        v-if="isListDisplay && !props.isNarrowToolbar"
        v-model="listMultiColumnModel"
        data-id="bookshelf-list-multi-column-switch"
        class="px-2"
        :label="t('bookshelf.listMultiColumn', 'Auto multi-column by width')"
        :description="t('bookshelf.listMultiColumnHint', 'When on, the list uses extra columns when the container is wide enough')"
      />
      <SettingSwitch
        v-model="showSyncBadgeModel"
        data-id="bookshelf-sync-badge-switch"
        class="px-2"
        :label="t('bookshelf.syncStatus', 'Sync status')"
        :description="t('bookshelf.syncStatusHint', 'When on, show a sync status badge on each document cover')"
      />
      <SettingSwitch
        v-model="showContinueReadingModel"
        data-id="bookshelf-continue-reading-switch"
        class="px-2"
        :label="t('bookshelf.showContinueReading', 'Show quick resume card')"
        :description="t('bookshelf.showContinueReadingHint', 'When on, show a continue-reading shortcut card at the bottom of the bookshelf')"
      />
    </div>
  </div>
</template>
