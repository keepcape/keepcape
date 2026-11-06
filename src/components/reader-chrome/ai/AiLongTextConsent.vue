<script setup lang="ts">
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'

defineProps<{
  open: boolean
  charCount: number
}>()

const emit = defineEmits<{
  yes: []
  no: []
}>()

const { t } = useLocale()
</script>

<template>
  <Transition name="pop-overlay">
  <div
    v-if="open"
    class="absolute inset-0 z-40 flex items-center justify-center"
    data-reader-overlay
  >
    <div class="pop-backdrop absolute inset-0 bg-black/20" />
    <div class="pop-scale pop-origin-center relative z-10 mx-6 max-w-sm rounded-xl border border-border bg-card p-4 text-sm shadow-lg">
      <p>
        {{
          t(
            'reader.askLongTextWhenUseAi',
            'This document is over {charCount} characters and will use many tokens. Continue analyzing with AI? Yes uses the book; No answers from general knowledge.',
            { charCount },
          )
        }}
      </p>
      <div class="mt-3 flex justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" @click="emit('no')">
          {{ t('reader.no', 'No') }}
        </Button>
        <Button type="button" size="sm" @click="emit('yes')">
          {{ t('reader.yes', 'Yes') }}
        </Button>
      </div>
    </div>
  </div>
  </Transition>
</template>
