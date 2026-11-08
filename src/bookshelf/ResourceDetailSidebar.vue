<script setup lang="ts">
import { computed } from 'vue'
import { ArrowLeft, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import PanelPinButtons from '@/components/reader-chrome/panels/PanelPinButtons.vue'
import { useLocale } from '@/i18n'
import { BottomSheet } from '@/components/ui/bottom-sheet'
import ResourceDetail from './ResourceDetail.vue'
import type { BookshelfItem, ResourceDetailEditType } from './types'
import { useBookshelfStore } from './useBookshelfStore'

const props = withDefaults(
  defineProps<{
    resource: BookshelfItem
    floating?: boolean
    width: number
    showPin?: boolean
  }>(),
  {
    floating: false,
    showPin: true,
  },
)

const emit = defineEmits<{
  close: []
  back: []
  open: []
  edit: []
  move: []
  editDetail: [type: ResourceDetailEditType]
  delete: []
  confirmNoSync: []
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
const isSheet = computed(() => props.floating && !props.showPin)
</script>

<template>
  <BottomSheet
    v-if="isSheet"
    fill
    max-height="90%"
    overlay-class="z-40"
    overlay-id="resource-detail-sidebar"
    backdrop-id="resource-detail-backdrop"
    panel-id="resource-detail-panel"
    panel-class="bg-background"
    :backdrop-aria-label="t('reader.close', 'Close')"
    @close="emit('close')"
  >
    <template #header>
      <header class="flex items-center gap-2 px-3 pb-2">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-8 text-muted-foreground hover:text-foreground"
          data-id="resource-detail-back"
          :title="t('reader.back', 'Back')"
          @click="emit('back')"
        >
          <ArrowLeft class="rtl:-scale-x-100" />
        </Button>
        <h2 class="min-w-0 truncate text-sm font-semibold">
          {{ t('bookshelf.detail', 'Details') }}
        </h2>
      </header>
    </template>
    <ResourceDetail
      class="min-h-0 flex-1"
      :resource="resource"
      @open="emit('open')"
      @edit="emit('edit')"
      @move="emit('move')"
      @edit-detail="emit('editDetail', $event)"
      @delete="emit('delete')"
      @confirm-no-sync="emit('confirmNoSync')"
    />
  </BottomSheet>
  <div
    v-else
    :class="floating ? 'absolute inset-0 z-30' : 'flex h-full shrink-0 flex-col bg-background'"
    :style="floating ? undefined : { width: `${props.width}px` }"
    data-id="resource-detail-sidebar"
  >
    <button
      v-if="floating"
      class="absolute inset-0 bg-black/40"
      type="button"
      data-id="resource-detail-backdrop"
      :aria-label="t('reader.close', 'Close')"
      @click="emit('close')"
    />
    <aside
      class="flex h-full min-h-0 flex-col bg-background pb-safe-b pe-safe-r"
      :class="floating
        ? 'absolute inset-y-0 end-0 z-10 shadow-xl'
        : 'min-w-0'"
      :style="{ width: `${props.width}px` }"
      data-id="resource-detail-panel"
    >
      <header class="flex shrink-0 items-center justify-between gap-2 border-b px-3 py-2">
        <h2 class="min-w-0 truncate text-sm font-semibold">
          {{ t('bookshelf.detail', 'Details') }}
        </h2>
        <div class="flex shrink-0 items-center">
          <PanelPinButtons
            class="size-8 text-muted-foreground hover:text-foreground"
            :fixed="bookshelf.isResourceDetailPinned"
            :show-pin="showPin"
            @toggle-fixed="bookshelf.setResourceDetailPinned(!bookshelf.isResourceDetailPinned)"
          />
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            class="size-8 text-muted-foreground hover:text-foreground"
            data-id="resource-detail-close"
            :title="t('reader.close', 'Close')"
            @click="emit('close')"
          >
            <X class="size-4" />
          </Button>
        </div>
      </header>
      <div class="min-h-0 min-w-0 flex-1">
        <ResourceDetail
          :resource="resource"
          @open="emit('open')"
          @edit="emit('edit')"
          @move="emit('move')"
          @edit-detail="emit('editDetail', $event)"
          @delete="emit('delete')"
          @confirm-no-sync="emit('confirmNoSync')"
        />
      </div>
    </aside>
  </div>
</template>
