<script setup lang="ts">
import { Search } from '@lucide/vue'
import { onMounted, ref } from 'vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'

const keyword = defineModel<string>({ required: true })

defineProps<{
  count: number
  placeholder: string
  searchLabel: string
}>()

const emit = defineEmits<{
  cancel: []
}>()

const { t } = useLocale()
const inputEl = ref<HTMLInputElement | null>(null)

const onKeydown = (evt: KeyboardEvent) => {
  if (evt.isComposing || evt.keyCode === 229) {
    return
  }
  if (evt.key === 'Escape') {
    evt.preventDefault()
    emit('cancel')
  }
}

onMounted(() => {
  inputEl.value?.focus()
})
</script>

<template>
  <div class="flex min-w-0 flex-1 items-center gap-1">
    <div class="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md bg-muted/40 px-2">
      <Search class="pointer-events-none size-3.5 shrink-0 text-muted-foreground" />
      <input
        ref="inputEl"
        v-model="keyword"
        type="search"
        spellcheck="false"
        autocomplete="off"
        class="h-8 min-w-0 flex-1 appearance-none bg-transparent text-sm font-normal outline-none"
        :placeholder="placeholder"
        :aria-label="searchLabel"
        @keydown="onKeydown"
      >
      <span class="shrink-0 tabular-nums text-sm text-muted-foreground">
        {{ count }}
      </span>
    </div>
    <Button
      variant="ghost"
      type="button"
      size="sm"
      class="h-8 shrink-0 px-2 font-normal text-muted-foreground"
      @click="emit('cancel')"
    >
      {{ t('reader.cancel', 'Cancel') }}
    </Button>
  </div>
</template>
