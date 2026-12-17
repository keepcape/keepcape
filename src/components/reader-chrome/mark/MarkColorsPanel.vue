<script setup lang="ts">
import { ChevronLeft } from '@lucide/vue'
import { useLocale } from '@/i18n'
import { Button } from '@/components/ui/button'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { isSameMarkColor, MARK_COLOR_SWATCHES } from './markToolbarColors'

const props = defineProps<{
  activeColor: string
}>()

const emit = defineEmits<{
  back: []
  pick: [color: string]
}>()

const { t } = useLocale()

const isColorActive = (color: string) => isSameMarkColor(props.activeColor, color)

const onPickSwatch = (event: MouseEvent) => {
  let node: Node | null = event.target as Node | null
  while (node && node.nodeType !== 1) {
    node = node.parentNode
  }
  const color = (node as Element | null)
    ?.closest?.('button[data-color]')
    ?.getAttribute('data-color')
  if (color) {
    emit('pick', color)
  }
}
</script>

<template>
  <div
    class="flex max-h-[min(70vh,480px,var(--mark-panel-max-h,70vh))] w-full max-w-full min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-md"
    @pointerdown.stop
  >
    <div class="grid min-h-10 grid-cols-[1fr_auto_1fr] items-center gap-1 px-3 py-1">
      <div class="flex items-center">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-8"
          :aria-label="t('reader.backToToolbar', 'Back')"
          :title="t('reader.backToToolbar', 'Back')"
          @click.stop="emit('back')"
        >
          <ChevronLeft class="size-4 rtl:-scale-x-100" />
        </Button>
      </div>
      <span class="text-center text-[13px] font-normal leading-[1.4]">
        {{ t('reader.toolbarMoreColors', 'More colors') }}
      </span>
      <div class="flex items-center justify-end" />
    </div>

    <div
      class="mb-3 grid min-h-0 max-h-[min(50vh,150px)] grid-cols-[repeat(auto-fill,minmax(28px,1fr))] gap-[5px] overflow-auto px-3 pb-3 pt-1 [contain:layout]"
      :class="THIN_SCROLLBAR_CLASS"
      @click.stop="onPickSwatch"
    >
      <button
        v-for="swatch in MARK_COLOR_SWATCHES"
        :key="swatch.color"
        type="button"
        :data-color="swatch.color"
        class="inline-flex aspect-[28/20] min-h-5 w-full cursor-pointer items-center justify-center rounded-[3px] border-0 p-0"
        :style="{
          background: swatch.background,
          color: swatch.checkColor,
        }"
        :aria-label="swatch.color"
        :aria-pressed="isColorActive(swatch.color)"
      >
        <svg
          v-if="isColorActive(swatch.color)"
          class="size-3.5 shrink-0 fill-current opacity-90"
          viewBox="0 0 1024 1024"
          aria-hidden="true"
        >
          <use href="#icon-check-line" />
        </svg>
      </button>
    </div>
  </div>
</template>
