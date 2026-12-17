<script setup lang="ts">
import { Check, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'

defineProps<{
  count: number
  allSelected: boolean
}>()

const emit = defineEmits<{
  cancel: []
  selectAll: []
}>()

const { t } = useLocale()
</script>

<template>
  <div class="flex min-w-0 flex-1 items-center justify-between gap-2">
    <Button
      type="button"
      size="icon-sm"
      variant="ghost"
      class="size-8 text-muted-foreground"
      :title="t('reader.annotationSelectCancel', 'Cancel')"
      :aria-label="t('reader.annotationSelectCancel', 'Cancel')"
      @click="emit('cancel')"
    >
      <X class="size-3.5" />
    </Button>
    <span class="min-w-0 truncate px-1 text-sm text-muted-foreground">
      {{ t('reader.annotationSelectedCount', '{count} selected', { count }) }}
    </span>
    <button
      type="button"
      class="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground"
      :title="t('reader.annotationSelectAll', 'Select all')"
      :aria-label="t('reader.annotationSelectAll', 'Select all')"
      :aria-pressed="allSelected"
      @click="emit('selectAll')"
    >
      <span
        class="flex size-4 items-center justify-center rounded-full border"
        :class="allSelected ? 'border-primary bg-primary text-primary-foreground' : 'border-muted-foreground/50'"
      >
        <Check
          v-if="allSelected"
          class="size-3"
          :stroke-width="2.75"
        />
      </span>
    </button>
  </div>
</template>
