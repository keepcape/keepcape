<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { DynamicScroller, DynamicScrollerItem } from 'vue-virtual-scroller'
import 'vue-virtual-scroller/index.css'
import type { ISearcher, SearchMatch, SearchResult } from '@/services/search'

const ITEM_GAP_Y_PX = 2
const ITEM_MIN_SIZE = 56 + ITEM_GAP_Y_PX * 2
const LIST_MAX_HEIGHT = 640
/** Outer wrapper uses `py-1`; keep the scroller from spilling past that padding. */
const LIST_PADDING_Y = 8
const VIEWPORT_BOTTOM_GAP = 8
/** Extra pixels rendered above/below the viewport so fast scrolls do not flash empty rows. */
const SCROLL_BUFFER = 800

const props = defineProps<{
  result: SearchResult
  searcher: ISearcher
  searching?: boolean
  t: (key: string, fallback: string, vars?: Record<string, string | number>) => string
  gotoSearchResult: (item: SearchMatch) => Promise<void>
  fill?: boolean
}>()

const rootRef = ref<HTMLElement | null>(null)
const scrollerRef = ref<{ scrollToItem?: (index: number) => void } | null>(null)
const showTextMap = ref<Record<string, string>>({})
const pendingIds = new Set<string>()
const viewportMaxHeight = ref(LIST_MAX_HEIGHT)

const updateViewportMaxHeight = () => {
  if (props.fill) {
    return
  }
  const viewportHeight = window.innerHeight
  const top = rootRef.value?.getBoundingClientRect().top
  const available =
    top == null
      ? viewportHeight - VIEWPORT_BOTTOM_GAP
      : viewportHeight - top - LIST_PADDING_Y - VIEWPORT_BOTTOM_GAP
  viewportMaxHeight.value = Math.max(
    ITEM_MIN_SIZE,
    Math.min(LIST_MAX_HEIGHT, Math.floor(available)),
  )
}

const scrollerStyle = computed(() => {
  if (props.fill) {
    return { height: '100%' }
  }
  const estimated = Math.max(props.result.items.length * ITEM_MIN_SIZE, ITEM_MIN_SIZE)
  return {
    height: `${Math.min(estimated, viewportMaxHeight.value)}px`,
  }
})

const locationLabel = (item: SearchMatch) => {
  if ('pageNumber' in item && typeof item.pageNumber === 'number') {
    return props.t('reader.searchPage', 'Page {page}', { page: item.pageNumber })
  }
  return ''
}

const ensureItemText = async (item: SearchMatch) => {
  if (showTextMap.value[item.id] || pendingIds.has(item.id)) {
    return
  }
  if (item.showText) {
    showTextMap.value = { ...showTextMap.value, [item.id]: item.showText }
    return
  }
  pendingIds.add(item.id)
  try {
    const text = await props.searcher.ensureShowText(item)
    if (text) {
      showTextMap.value = { ...showTextMap.value, [item.id]: text }
    }
  } finally {
    pendingIds.delete(item.id)
  }
}

const prefetchNearby = (items: SearchMatch[]) => {
  const batchSize = 40
  let offset = 0
  const runBatch = () => {
    const slice = items.slice(offset, offset + batchSize)
    if (slice.length === 0) {
      return
    }
    for (const item of slice) {
      void ensureItemText(item)
    }
    offset += batchSize
    if (offset < items.length) {
      window.setTimeout(runBatch, 0)
    }
  }
  runBatch()
}

watch(
  () => props.result.keyword,
  () => {
    showTextMap.value = {}
    pendingIds.clear()
  },
)

watch(
  () => props.result.items,
  (items) => {
    for (const item of items) {
      if (item.showText && !showTextMap.value[item.id]) {
        showTextMap.value[item.id] = item.showText
      }
    }
    prefetchNearby(items)
  },
  { immediate: true },
)

const scrollIntoCurrentSearchItem = () => {
  const index = props.result.index
  if (index < 0) {
    return
  }
  scrollerRef.value?.scrollToItem?.(index)
  window.setTimeout(() => {
    scrollerRef.value?.scrollToItem?.(index)
  }, 80)
}

defineExpose({ scrollIntoCurrentSearchItem })

watch(
  () => props.result.index,
  async () => {
    await nextTick()
    scrollIntoCurrentSearchItem()
    const active = props.result.items[props.result.index]
    if (active) {
      void ensureItemText(active)
    }
  },
)

const onItemVisible = (item: SearchMatch) => {
  void ensureItemText(item)
}

onMounted(() => {
  updateViewportMaxHeight()
  window.addEventListener('resize', updateViewportMaxHeight)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', updateViewportMaxHeight)
})

watch(
  () => [props.fill, props.result.items.length] as const,
  async () => {
    await nextTick()
    updateViewportMaxHeight()
  },
)
</script>

<template>
  <div
    ref="rootRef"
    class="ps-2 pe-1 py-1"
    :class="fill ? 'flex h-full min-h-0 flex-1 flex-col border-t' : ''"
    :style="{ '--search-result-gap-y': `${ITEM_GAP_Y_PX}px` }"
  >
    <DynamicScroller
      v-if="result.total > 0"
      ref="scrollerRef"
      class="search-result-list__scroller thin-scrollbar"
      :class="fill ? 'min-h-0 flex-1' : ''"
      :items="result.items"
      :min-item-size="ITEM_MIN_SIZE"
      :buffer="SCROLL_BUFFER"
      :style="scrollerStyle"
      :skip-hover="true"
      key-field="id"
    >
      <template #default="{ item, index, active }">
        <DynamicScrollerItem
          :item="item"
          :active="active"
          :data-index="index"
          :min-item-size="1"
          :size-dependencies="[showTextMap[item.id] || '', locationLabel(item)]"
          class="search-result-list__scroller-item"
          @update:active="(isActive: boolean) => isActive && onItemVisible(item)"
        >
          <button
            type="button"
            class="flex w-full cursor-pointer gap-2 rounded-md px-3 py-2 text-start text-sm"
            :class="result.index === index ? 'bg-accent' : ''"
            @click="gotoSearchResult(item)"
            @mouseenter="onItemVisible(item)"
            @focus="onItemVisible(item)"
          >
            <span class="min-w-6 shrink-0 text-muted-foreground">{{ index + 1 }}.</span>
            <div class="min-w-0 flex-1">
              <div
                class="line-clamp-2"
                v-html="showTextMap[item.id] || '…'"
              />
              <div
                v-if="locationLabel(item)"
                class="mt-0.5 text-xs text-muted-foreground"
              >
                {{ locationLabel(item) }}
              </div>
            </div>
          </button>
        </DynamicScrollerItem>
      </template>
    </DynamicScroller>
    <div
      v-else
      class="px-3 py-6 text-center text-sm text-muted-foreground"
    >
      {{
        searching
          ? t('reader.searching', 'Finding...')
          : t('reader.searchNoResults', 'No results')
      }}
    </div>
  </div>
</template>

<style scoped>
.search-result-list__scroller {
  position: relative;
  width: 100%;
}

.search-result-list__scroller :deep(.vue-recycle-scroller__item-wrapper) {
  box-sizing: border-box;
}

.search-result-list__scroller :deep(.vue-recycle-scroller__item-view) {
  box-sizing: border-box;
  width: 100%;
}

.search-result-list__scroller-item {
  display: block;
  width: 100%;
  box-sizing: border-box;
  padding-top: var(--search-result-gap-y, 4px);
  padding-bottom: var(--search-result-gap-y, 4px);
}
</style>
