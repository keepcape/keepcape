<script setup lang="ts">
import { ListChecks, Search } from '@lucide/vue'
import { onMounted, ref } from 'vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'

const keyword = defineModel<string>({ required: true })

const props = withDefaults(defineProps<{
  count: number
  placeholder: string
  searchLabel: string
  autofocus?: boolean
  selecting?: boolean
}>(), {
  autofocus: true,
  selecting: false,
})

const emit = defineEmits<{
  cancel: []
  share: []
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
  if (props.autofocus) {
    inputEl.value?.focus()
  }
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
      size="xs"
      class="h-8 shrink-0 px-2 font-normal text-muted-foreground"
      @click="emit('cancel')"
    >
      {{ t('reader.cancel', 'Cancel') }}
    </Button>
    <span
      class="h-4 w-px shrink-0 bg-border"
      aria-hidden="true"
    />
    <Button
      size="icon-sm"
      :variant="selecting ? 'secondary' : 'ghost'"
      type="button"
      class="size-7 shrink-0 text-muted-foreground"
      :title="t('reader.annotationSelect', 'Select')"
      :aria-label="t('reader.annotationSelect', 'Select')"
      :aria-pressed="selecting"
      @click="emit('share')"
    >
      <ListChecks class="size-3.5" />
    </Button>
  </div>
</template>
