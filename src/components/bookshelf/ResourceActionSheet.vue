<script setup lang="ts">
import { computed, ref } from 'vue'
import type { BookshelfItem } from '@/bookshelf/types'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import { useLocale } from '@/i18n'
import ResourceItemMenu from './ResourceItemMenu.vue'

const props = withDefaults(
  defineProps<{
    resource: BookshelfItem
    visible?: boolean
  }>(),
  {
    visible: true,
  },
)

const emit = defineEmits<{
  close: []
  detail: []
  edit: []
  move: []
  delete: []
  confirmNoSync: []
}>()

const { t } = useLocale()
const menuPanel = ref<'root' | 'mark'>('root')
const title = computed(
  () =>
    props.resource.title?.trim() ||
    props.resource.fileName?.trim() ||
    t('tabs.untitled', 'Untitled'),
)
</script>

<template>
  <BottomSheet
    max-height="70%"
    overlay-class="z-40"
    :visible="visible"
    overlay-id="resource-action-sheet"
    backdrop-id="resource-action-sheet-backdrop"
    panel-id="resource-action-sheet-panel"
    panel-class="bg-popover px-2 text-popover-foreground"
    @close="emit('close')"
  >
    <template #header>
      <div
        v-if="menuPanel === 'root'"
        class="px-3 pb-2"
      >
        <p
          class="truncate px-1 text-xs text-muted-foreground"
          data-id="resource-action-sheet-title"
        >
          {{ title }}
        </p>
      </div>
    </template>
    <ResourceItemMenu
      :resource="resource"
      layout="sheet"
      @close="emit('close')"
      @detail="emit('detail')"
      @edit="emit('edit')"
      @move="emit('move')"
      @delete="emit('delete')"
      @confirm-no-sync="emit('confirmNoSync')"
      @panel-change="menuPanel = $event"
    />
  </BottomSheet>
</template>
