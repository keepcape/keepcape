<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { ChevronLeft } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useLocale } from '@/i18n'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import type { FulltextTranslateController } from '@/fulltext-translate/FulltextTranslateController'
import type { BookGlossary, BookGlossaryEntry } from '@/fulltext-translate/glossary'

const props = defineProps<{
  controller: FulltextTranslateController
}>()

const emit = defineEmits<{
  back: []
}>()

const { t } = useLocale()
const glossary = ref<BookGlossary | null>(null)
const isLoading = ref(false)
const editingId = ref('')
const draftTarget = ref('')

const entries = computed(() => glossary.value?.entries ?? [])
const lockedCount = computed(() => entries.value.filter((entry) => entry.locked).length)

const load = async () => {
  isLoading.value = true
  try {
    glossary.value = await props.controller.loadGlossary()
    if (!glossary.value.extracted) {
      glossary.value = await props.controller.ensureGlossaryExtracted()
    }
  } finally {
    isLoading.value = false
  }
}

onMounted(() => {
  void load()
})

const lockEntry = async (entry: BookGlossaryEntry) => {
  glossary.value = await props.controller.lockGlossaryName(entry.id)
}

const startRename = (entry: BookGlossaryEntry) => {
  editingId.value = entry.id
  draftTarget.value = entry.target
}

const commitRename = async (entry: BookGlossaryEntry) => {
  const next = draftTarget.value.trim()
  editingId.value = ''
  if (!next) {
    return
  }
  glossary.value = await props.controller.renameGlossaryName(entry.id, next)
}

const onTargetClick = (entry: BookGlossaryEntry) => {
  if (entry.locked) {
    startRename(entry)
    return
  }
  void lockEntry(entry)
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <header class="flex h-10 shrink-0 items-center gap-1 border-b px-2 text-sm font-medium">
      <Button
        size="icon-sm"
        variant="ghost"
        type="button"
        class="size-8"
        :title="t('reader.back', 'Back')"
        :aria-label="t('reader.back', 'Back')"
        @click="emit('back')"
      >
        <ChevronLeft class="rtl:-scale-x-100" />
      </Button>
      <span class="min-w-0 flex-1 truncate">
        {{ t('reader.bookGlossary', 'Names in this book') }}
      </span>
    </header>
    <div :class="['min-h-0 flex-1 overflow-auto px-3 py-3', THIN_SCROLLBAR_CLASS]">
      <p class="mb-3 text-xs leading-5 text-muted-foreground">
        {{ t('reader.bookGlossaryHint', 'Tap a name to lock it. Later pages will keep that rendering.') }}
      </p>
      <p
        v-if="isLoading"
        class="py-8 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.bookGlossaryLoading', 'Collecting names…') }}
      </p>
      <p
        v-else-if="entries.length === 0"
        class="py-8 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.bookGlossaryEmpty', 'Names appear after the opening pages are read.') }}
      </p>
      <ul
        v-else
        class="space-y-2"
      >
        <li
          v-for="entry in entries"
          :key="entry.id"
          class="rounded-lg border border-border/70 bg-background px-3 py-2"
        >
          <div class="text-xs text-muted-foreground">
            {{ entry.source }}
          </div>
          <div class="mt-1 flex items-center gap-2">
            <input
              v-if="editingId === entry.id"
              v-model="draftTarget"
              class="h-8 min-w-0 flex-1 rounded-md border border-input bg-transparent px-2 text-sm outline-none"
              @keydown.enter="commitRename(entry)"
              @blur="commitRename(entry)"
            >
            <button
              v-else
              type="button"
              class="min-w-0 flex-1 truncate text-start text-sm font-medium hover:text-primary"
              @click="onTargetClick(entry)"
            >
              {{ entry.target }}
            </button>
            <span
              class="shrink-0 text-xs"
              :class="entry.locked ? 'text-primary' : 'text-muted-foreground'"
            >
              {{ entry.locked
                ? t('reader.bookGlossaryLocked', 'Locked')
                : t('reader.bookGlossaryLock', 'Lock') }}
            </span>
          </div>
        </li>
      </ul>
      <p
        v-if="!isLoading && lockedCount > 0"
        class="mt-3 text-xs text-muted-foreground"
      >
        {{ t('reader.bookGlossaryLockedCount', '{count} locked').replace('{count}', String(lockedCount)) }}
      </p>
    </div>
  </div>
</template>
