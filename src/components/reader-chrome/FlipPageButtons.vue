<script setup lang="ts">
import { ChevronLeft, ChevronRight } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { FLIP_NEXT_CLASS, FLIP_PREV_CLASS } from './constants'

defineProps<{
  showPrevious: boolean
  showNext: boolean
  canPrevious: boolean
  canNext: boolean
  rtl?: boolean
}>()

const emit = defineEmits<{
  previous: []
  next: []
}>()

const flipButtonClass =
  'pointer-events-auto absolute top-1/2 size-8 -translate-y-1/2 rounded-full transition-colors hover:bg-primary hover:text-primary-foreground'
</script>

<template>
  <div class="pointer-events-none absolute inset-0 z-20">
    <Button
      v-show="showPrevious"
      class="text-muted-foreground"
      :class="[FLIP_PREV_CLASS, flipButtonClass, rtl ? 'right-[max(0.25rem,var(--safe-r))]' : 'left-[max(0.25rem,var(--safe-l))]']"
      :style="{ opacity: canPrevious ? 1 : 0.4 }"
      size="icon"
      variant="secondary"
      type="button"
      @click.stop="emit('previous')"
    >
      <ChevronRight v-if="rtl" class="size-5" />
      <ChevronLeft v-else class="size-5" />
    </Button>
    <Button
      v-show="showNext"
      class="text-muted-foreground"
      :class="[FLIP_NEXT_CLASS, flipButtonClass, rtl ? 'left-[max(0.25rem,var(--safe-l))]' : 'right-[max(0.25rem,var(--safe-r))]']"
      :style="{ opacity: canNext ? 1 : 0.4 }"
      size="icon"
      variant="secondary"
      type="button"
      @click.stop="emit('next')"
    >
      <ChevronLeft v-if="rtl" class="size-5" />
      <ChevronRight v-else class="size-5" />
    </Button>
  </div>
</template>
