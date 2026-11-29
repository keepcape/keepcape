<script setup lang="ts">
import { Button } from '@/components/ui/button'
import AppModal from '@/components/ui/overlay/AppModal.vue'
import { useLocale } from '@/i18n'

defineProps<{
  count: number
  busy?: boolean
}>()

const open = defineModel<boolean>('open', { default: false })

const emit = defineEmits<{
  confirm: []
}>()

const { t } = useLocale()
</script>

<template>
  <AppModal
    :open="open"
    panel-class="w-[min(420px,calc(100%-2rem))]"
    data-reader-overlay
    @close="open = false"
  >
    <div class="flex flex-col gap-3">
      <h2 class="px-3 text-base font-medium">
        {{ t('reader.deleteSelectedTitle', 'Delete selected') }}
      </h2>
      <p class="px-3 text-sm leading-6 text-muted-foreground">
        {{
          t(
            'reader.deleteSelectedHint',
            'This will delete {count} items. This cannot be undone.',
            { count },
          )
        }}
      </p>
      <div class="flex justify-end gap-2 px-3">
        <Button
          type="button"
          size="sm"
          variant="outline"
          :disabled="busy"
          @click="open = false"
        >
          {{ t('reader.cancel', 'Cancel') }}
        </Button>
        <Button
          type="button"
          size="sm"
          variant="destructive"
          :disabled="busy"
          @click="emit('confirm')"
        >
          {{ t('reader.delete', 'Delete') }}
        </Button>
      </div>
    </div>
  </AppModal>
</template>
