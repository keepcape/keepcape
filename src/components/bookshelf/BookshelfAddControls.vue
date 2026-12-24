<script setup lang="ts">
import { Plus } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { useBookshelfStore } from '@/stores/useBookshelfStore'

defineProps<{
  isNarrow: boolean
  showImportLabel: boolean
}>()

const { t } = useLocale()
const bookshelf = useBookshelfStore()
</script>

<template>
  <div
    class="inline-flex items-center"
    data-id="bookshelf-add"
  >
    <Button
      type="button"
      :size="isNarrow ? 'icon-sm' : 'sm'"
      class="rounded-full bg-muted text-muted-foreground shadow-none hover:bg-accent hover:text-foreground"
      data-id="bookshelf-import"
      :disabled="bookshelf.isImporting"
      :title="t('bookshelf.import', 'Import')"
      aria-haspopup="dialog"
      :aria-expanded="bookshelf.isImportPanelOpen"
      @click="bookshelf.openImportPanel()"
    >
      <Plus class="size-4.5" />
      <span v-if="!isNarrow && showImportLabel">{{ t('bookshelf.import', 'Import') }}</span>
    </Button>
  </div>
</template>
