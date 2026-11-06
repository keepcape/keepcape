<script setup lang="ts">
import { useLocale } from '@/i18n'
import type { TabContent } from '@/tabs'

defineProps<{
  tab: TabContent
}>()

const { t } = useLocale()
</script>

<template>
  <div
    class="flex min-h-0 flex-1 items-center justify-center p-6 text-sm text-muted-foreground"
    data-id="unknown-tab"
  >
    {{ t('tabs.unknown', 'Unknown tab type') }}: {{ tab.type }}
  </div>
</template>
