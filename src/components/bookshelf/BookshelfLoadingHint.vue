<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { LoaderCircle } from '@lucide/vue'
import { useLocale } from '@/i18n'

const LOADING_HINT_DELAY_MS = 1500

const { t } = useLocale()
const isHintVisible = ref(false)
let hintTimer: ReturnType<typeof setTimeout> | undefined

onMounted(() => {
  hintTimer = setTimeout(() => {
    isHintVisible.value = true
  }, LOADING_HINT_DELAY_MS)
})

onBeforeUnmount(() => {
  if (hintTimer !== undefined) {
    clearTimeout(hintTimer)
  }
})
</script>

<template>
  <div
    v-if="isHintVisible"
    class="flex h-full min-h-48 flex-1 flex-col items-center justify-center gap-2 px-3 text-center"
    data-id="bookshelf-loading"
  >
    <LoaderCircle
      class="size-5 animate-spin text-muted-foreground"
      stroke-width="1.75"
    />
    <p class="text-sm text-muted-foreground">
      {{ t('bookshelf.loading', 'Loading…') }}
    </p>
  </div>
</template>
