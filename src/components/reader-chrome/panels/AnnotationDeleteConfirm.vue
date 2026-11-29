<script setup lang="ts">
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'

defineProps<{
  busy?: boolean
}>()

const emit = defineEmits<{
  cancel: []
  confirm: []
}>()

const { t } = useLocale()
</script>

<template>
  <div class="flex min-w-56 flex-col gap-2">
    <p class="px-1 text-sm leading-5">
      {{ t('reader.deleteItemConfirm', 'Delete this item? This cannot be undone.') }}
    </p>
    <div class="flex justify-end gap-2">
      <Button
        type="button"
        size="xs"
        variant="ghost"
        :disabled="busy"
        @click.stop="emit('cancel')"
      >
        {{ t('reader.cancel', 'Cancel') }}
      </Button>
      <Button
        type="button"
        size="xs"
        variant="destructive"
        :disabled="busy"
        @click.stop="emit('confirm')"
      >
        {{ t('reader.delete', 'Delete') }}
      </Button>
    </div>
  </div>
</template>
