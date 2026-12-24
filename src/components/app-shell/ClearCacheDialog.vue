<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { LoaderCircle, X } from '@lucide/vue'
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { Button } from '@/components/ui/button'
import { AppModal } from '@/components/ui/overlay'
import { useLocale } from '@/i18n'
import { DomNotifier } from '@/notifier/DomNotifier'
import { SMALL_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useHomeShellStore } from '@/stores'
import { getHostContext, hasHostContext } from '@/hostContext'
import {
  clearAppCacheItems,
  getAppCacheSnapshot,
  listAppCacheItems,
  type AppCacheItem,
  type AppCacheItemId,
} from '@/app-shell/appCache'

const { t } = useLocale()
const homeShell = useHomeShellStore()
const notifier = new DomNotifier()
const appCache = () => (hasHostContext() ? getHostContext().services.appCache : undefined)
const fileVisitor = () => (hasHostContext() ? getHostContext().fileVisitor : undefined)
const initialItems = getAppCacheSnapshot(appCache())
const items = ref<AppCacheItem[]>(initialItems ?? [])
const selectedIds = ref<AppCacheItemId[]>(
  initialItems?.filter((item) => item.isSafe).map((item) => item.id) ?? [],
)
const isLoading = ref(false)
const isClearing = ref(false)

const itemLabel = (id: AppCacheItemId) => {
  switch (id) {
    case 'fulltext':
      return t('app.cacheFulltext', 'Full-text translation cache')
    case 'spineTexts':
      return t('app.cacheSpineTexts', 'Document text cache')
    case 'tts':
      return t('app.cacheTts', 'Speech cache')
    case 'fonts':
      return t('app.cacheFonts', 'Imported fonts')
    case 'books':
      return t('app.cacheBooks', 'Downloaded book files')
    case 'collectedImages':
      return t('app.cacheCollectedImages', 'Collected images')
  }
}

const itemSideEffect = (id: AppCacheItemId) => {
  if (id === 'fonts') {
    return t(
      'app.cacheFontsSideEffect',
      'You will need to import the fonts again. Books using them will fall back to the default font.',
    )
  }
  if (id === 'books') {
    return t(
      'app.cacheBooksSideEffect',
      'Downloaded copies are removed. Cloud and link books download again the next time you open them. Books imported into the app stay.',
    )
  }
  if (id === 'collectedImages') {
    return t(
      'app.cacheCollectedImagesSideEffect',
      'Original collected images will be deleted. Thumbnails stay in the highlight list, but the full image cannot be viewed until you collect it again.',
    )
  }
  return ''
}

const canClear = computed(() => selectedIds.value.length > 0 && !isClearing.value && !isLoading.value)

const close = () => {
  if (isClearing.value) {
    return
  }
  homeShell.closeMoreDialog()
}

const isSelected = (id: AppCacheItemId) => selectedIds.value.includes(id)

const toggleItem = (id: AppCacheItemId, checked: boolean) => {
  if (checked) {
    if (!selectedIds.value.includes(id)) {
      selectedIds.value = [...selectedIds.value, id]
    }
    return
  }
  selectedIds.value = selectedIds.value.filter((item) => item !== id)
}

const applyItems = (next: AppCacheItem[]) => {
  items.value = next
  selectedIds.value = next.filter((item) => item.isSafe).map((item) => item.id)
  isLoading.value = false
}

const loadItems = async () => {
  const snapshot = getAppCacheSnapshot(appCache())
  if (snapshot) {
    applyItems(snapshot)
    return
  }
  isLoading.value = true
  try {
    applyItems(await listAppCacheItems(appCache()))
  } finally {
    isLoading.value = false
  }
}

const onClear = async () => {
  if (!canClear.value) {
    return
  }
  isClearing.value = true
  try {
    await clearAppCacheItems(appCache(), fileVisitor(), selectedIds.value)
    notifier.success(t('app.cacheCleared', 'Cache cleared'))
    homeShell.closeMoreDialog()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    notifier.error(
      t('app.cacheClearFailed', 'Failed to clear cache') + (message ? `: ${message}` : ''),
    )
  } finally {
    isClearing.value = false
  }
}

watch(
  () => homeShell.moreDialog === 'clearCache',
  (isOpen) => {
    if (isOpen) {
      void loadItems()
    }
  },
  { immediate: true },
)
</script>

<template>
  <AppModal
    :open="homeShell.moreDialog === 'clearCache'"
    overlay-id="app-clear-cache-dialog"
    panel-class="flex max-h-full w-[min(420px,100%)] flex-col"
    @close="close"
  >
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class="absolute end-2 top-2"
        :title="t('reader.close', 'Close')"
        data-id="app-clear-cache-close"
        :disabled="isClearing"
        @click="close"
      >
        <X class="size-4" />
      </Button>
      <h2 class="mb-3 shrink-0 pe-8 text-sm font-medium">
        {{ t('app.clearCacheTitle', 'Clear cache') }}
      </h2>
      <div
        v-if="isLoading"
        class="flex min-h-24 items-center justify-center text-sm text-muted-foreground"
        data-id="app-clear-cache-loading"
      >
        <LoaderCircle class="size-4 animate-spin" />
      </div>
      <p
        v-else-if="items.length === 0"
        class="flex min-h-24 flex-1 items-center justify-center text-sm text-muted-foreground"
        data-id="app-clear-cache-empty"
      >
        {{ t('app.cacheEmpty', 'No cache to clear') }}
      </p>
      <div
        v-else
        class="min-h-0 flex-1 overflow-y-auto"
        :class="SMALL_SCROLLBAR_CLASS"
        data-id="app-clear-cache-list"
      >
        <label
          v-for="item in items"
          :key="item.id"
          class="flex cursor-pointer items-start gap-3 rounded-md px-2 py-2 hover:bg-accent"
          :data-id="`app-clear-cache-item-${item.id}`"
        >
          <input
            class="mt-1 size-4 shrink-0 accent-primary"
            type="checkbox"
            :checked="isSelected(item.id)"
            :disabled="isClearing"
            :data-id="`app-clear-cache-check-${item.id}`"
            @change="toggleItem(item.id, ($event.target as HTMLInputElement).checked)"
          >
          <div class="min-w-0 flex-1">
            <div class="flex items-start justify-between gap-3">
              <span class="text-sm">{{ itemLabel(item.id) }}</span>
              <span
                class="shrink-0 text-xs text-muted-foreground"
                dir="ltr"
              >{{ formatFileSize(item.size) }}</span>
            </div>
            <p
              v-if="itemSideEffect(item.id)"
              class="mt-1 text-xs leading-relaxed text-muted-foreground"
              :data-id="`app-clear-cache-side-effect-${item.id}`"
            >
              {{ itemSideEffect(item.id) }}
            </p>
          </div>
        </label>
      </div>
      <div class="mt-5 flex shrink-0 justify-end">
        <Button
          type="button"
          size="sm"
          variant="destructive"
          data-id="app-clear-cache-confirm"
          :disabled="!canClear"
          @click="onClear"
        >
          <LoaderCircle
            v-if="isClearing"
            class="size-4 animate-spin"
          />
          {{
            isClearing
              ? t('app.cacheClearing', 'Clearing')
              : t('app.clearCache', 'Clear cache')
          }}
        </Button>
      </div>
  </AppModal>
</template>
