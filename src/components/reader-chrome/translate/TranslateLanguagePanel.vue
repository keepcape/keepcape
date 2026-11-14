<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { Language } from '@foxycape/core/kernal'
import { ChevronLeft, Search } from '@lucide/vue'
import { useLocale } from '@/i18n'
import { Button } from '@/components/ui/button'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'

const props = defineProps<{
  languages: Language[]
  currentCode: string
  fill?: boolean
}>()

const emit = defineEmits<{
  back: []
  pick: [code: string]
  layout: []
}>()

const { t } = useLocale()
const search = ref('')
const listEl = ref<HTMLElement | null>(null)

const filteredLanguages = computed(() => {
  const keyword = search.value.trim().toLowerCase()
  if (!keyword) {
    return props.languages
  }
  return props.languages.filter((lang) => {
    return (
      lang.title?.toLowerCase().includes(keyword) ||
      lang.code?.toLowerCase().includes(keyword) ||
      lang.nativeTitle?.toLowerCase().includes(keyword)
    )
  })
})

const requestLayout = async () => {
  await nextTick()
  emit('layout')
}

const scrollToCurrent = async () => {
  await nextTick()
  const list = listEl.value
  const item = list?.querySelector<HTMLElement>('[aria-selected="true"]')
  if (!list || !item) {
    return
  }
  const listRect = list.getBoundingClientRect()
  const itemRect = item.getBoundingClientRect()
  const delta = itemRect.top - listRect.top - list.clientHeight / 2 + itemRect.height / 2
  list.scrollTop += delta
}

onMounted(async () => {
  await requestLayout()
  await scrollToCurrent()
})

watch(search, () => {
  void requestLayout()
})
</script>

<template>
  <div
    class="flex w-full flex-col overflow-hidden"
    :class="fill ? 'min-h-0 flex-1' : 'max-h-[min(70vh,480px,var(--mark-panel-max-h,70vh))]'"
  >
    <div class="grid min-h-10 grid-cols-[1fr_auto_1fr] items-center gap-1 px-3 py-1">
      <div class="flex items-center">
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          class="size-7"
          :aria-label="t('reader.backToToolbar', 'Back')"
          :title="t('reader.backToToolbar', 'Back')"
          @click.stop="emit('back')"
        >
          <ChevronLeft class="size-4 rtl:-scale-x-100" />
        </Button>
      </div>
      <span class="text-center text-sm font-normal leading-[1.4]">
        {{ t('reader.translateTargetLanguage', 'Target language') }}
      </span>
      <div class="flex items-center justify-end" />
    </div>

    <div class="px-3 pb-2">
      <label
        class="flex items-center gap-2 rounded-lg border border-border bg-background px-2.5 py-1.5"
      >
        <Search class="size-3.5 shrink-0 opacity-60" />
        <input
          v-model="search"
          type="search"
          class="min-w-0 flex-1 border-0 bg-transparent text-[13px] outline-none"
          :placeholder="t('reader.searchLanguage', 'Filter languages')"
          @pointerdown.stop
        />
      </label>
    </div>

    <div
      ref="listEl"
      class="flex min-h-0 flex-1 flex-col overflow-auto px-2 pb-3 gap-1"
      :class="THIN_SCROLLBAR_CLASS"
    >
      <p
        v-if="filteredLanguages.length === 0"
        class="m-0 px-2 py-4 text-center text-[13px] text-muted-foreground"
      >
        {{ t('reader.noLanguageMatches', 'No matching languages') }}
      </p>
      <button
        v-for="lang in filteredLanguages"
        :key="lang.code"
        type="button"
        class="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-start text-sm hover:bg-accent"
        :class="lang.code === currentCode ? 'bg-accent' : ''"
        :aria-selected="lang.code === currentCode"
        @click.stop="emit('pick', lang.code)"
      >
        <span class="min-w-0 truncate">{{ lang.title || lang.code }}</span>
        <span
          v-if="lang.nativeTitle && lang.nativeTitle !== lang.title"
          class="shrink-0 text-xs text-muted-foreground"
        >
          {{ lang.nativeTitle }}
        </span>
      </button>
    </div>
  </div>
</template>
