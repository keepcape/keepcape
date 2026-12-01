<script setup lang="ts">
import { Sparkles, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'

defineProps<{
  lifted?: boolean
}>()

const emit = defineEmits<{
  return: []
  discard: []
}>()

const { t } = useLocale()
</script>

<template>
  <div
    class="ai-citation-return pointer-events-none absolute inset-x-0 z-30 flex justify-center px-3"
    :class="lifted ? 'bottom-[var(--chrome-bottom-float-safe)]' : 'bottom-0 pb-[calc(0.25rem+var(--safe-b))]'"
    data-ai-citation-return
  >
    <div class="pointer-events-auto flex items-center gap-2">
      <button
        type="button"
        class="flex items-center gap-1.5 rounded-full border bg-popover/95 px-3.5 py-2 text-sm text-popover-foreground shadow-[0_-8px_24px_rgba(0,0,0,0.12)] backdrop-blur-sm"
        @click="emit('return')"
      >
        <Sparkles class="size-4" :stroke-width="1.75" />
        {{ t('reader.back', 'Back') }}
      </button>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        class="size-9 rounded-full border bg-popover/95 text-popover-foreground shadow-[0_-8px_24px_rgba(0,0,0,0.12)] backdrop-blur-sm"
        :title="t('reader.close', 'Close')"
        :aria-label="t('reader.close', 'Close')"
        @click="emit('discard')"
      >
        <X class="size-4" />
      </Button>
    </div>
  </div>
</template>

<style scoped>
.ai-citation-return {
  animation: ai-citation-return-up 0.24s cubic-bezier(0.4, 0, 0.2, 1);
}

@keyframes ai-citation-return-up {
  from {
    opacity: 0;
    transform: translate3d(0, 0.75rem, 0);
  }
}
</style>
