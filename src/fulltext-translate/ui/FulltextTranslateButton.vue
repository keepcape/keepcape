<script setup lang="ts">
import { Languages } from '@lucide/vue'
import type { HTMLAttributes } from 'vue'
import { Button } from '@/components/ui/button'
import BusyRing from '@/components/reader-chrome/BusyRing.vue'
import { useLocale } from '@/i18n'
import { cn } from '@/lib/utils'

const props = defineProps<{
  isBusy?: boolean
  isActive?: boolean
  size?: 'icon-sm' | 'icon'
  strokeWidth?: number
  class?: HTMLAttributes['class']
}>()

const emit = defineEmits<{
  click: []
}>()

const { t } = useLocale()
</script>

<template>
  <Button
    :size="size ?? 'icon-sm'"
    :variant="isActive ? 'secondary' : 'ghost'"
    :class="cn('relative', props.class)"
    type="button"
    data-id="toggle-fulltext-translate"
    :title="t('reader.fulltextTranslate', 'Full-text translate')"
    @click="emit('click')"
  >
    <Languages :stroke-width="strokeWidth ?? 2"  class="size-4" />
    <BusyRing :active="isBusy" />
  </Button>
</template>
