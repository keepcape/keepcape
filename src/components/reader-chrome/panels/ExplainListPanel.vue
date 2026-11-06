<script setup lang="ts">
import { EventNames, Theme, type Reader } from '@foxycape/core/kernal'
import { ArrowUpDown, Search } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { popFromTriggerClass, useDismissOnOutside, useHistoryLayer, useReaderOverlayMenu } from '@/composables'
import { useLocale } from '@/i18n'
import {
  explainMarkMatchesKeyword,
  type ExplainMark,
} from '@/fulltext-translate/unstuck/explainMark'
import { listExplainMarks } from '@/fulltext-translate/unstuck/explainStore'
import { getSimpleId } from '@/mediaTypes/relatedId'
import ExplainListItem from './ExplainListItem.vue'
import { type MarkSortMode } from './markListGroup'

type SortOption = {
  mode: MarkSortMode
  label: string
}

type ExplainGroup = {
  key: string
  title: string
  items: ExplainMark[]
}

const props = defineProps<{
  reader: Reader | null
}>()

const { t } = useLocale()
const keyword = ref('')
const marks = ref<ExplainMark[]>([])
const loading = ref(true)
const sortMode = ref<MarkSortMode>('progress')
const searchOpen = ref(false)
const sortMenuOpen = ref(false)
const searchInputEl = ref<HTMLInputElement | null>(null)
const sortMenuRoot = ref<HTMLElement | null>(null)
const searchMenuRoot = ref<HTMLElement | null>(null)
const {
  menuEl: sortMenuEl,
  menuStyle: sortMenuStyle,
  menuAbove: sortMenuAbove,
  rootEl: sortRootEl,
  triggerDir: sortTriggerDir,
  syncMenuPosition: syncSortMenuPosition,
} = useReaderOverlayMenu(sortMenuRoot)
const {
  menuEl: searchMenuEl,
  menuStyle: searchMenuStyle,
  menuAbove: searchMenuAbove,
  rootEl: searchRootEl,
  triggerDir: searchTriggerDir,
  syncMenuPosition: syncSearchMenuPosition,
} = useReaderOverlayMenu(searchMenuRoot)

const emit = defineEmits<{
  navigated: []
}>()

const listRoot = ref<HTMLElement | null>(null)
const stickyTitle = ref('')
let loadSeq = 0

const simpleId = computed(() => (props.reader ? getSimpleId(props.reader) : ''))

const sortOptions = computed<SortOption[]>(() => [
  {
    mode: 'progress',
    label: t('reader.sortProgressDefault', 'Default · in document'),
  },
  {
    mode: 'updateDesc',
    label: t('reader.sortUpdateDesc', 'Updated · descending'),
  },
  {
    mode: 'updateAsc',
    label: t('reader.sortUpdateAsc', 'Updated · ascending'),
  },
])

const filteredMarks = computed(() =>
  marks.value.filter((item) => explainMarkMatchesKeyword(item, keyword.value)),
)

const sortMarks = (items: ExplainMark[], mode: MarkSortMode) =>
  [...items].sort((left, right) => {
    if (mode === 'updateDesc' || mode === 'updateAsc') {
      const direction = mode === 'updateDesc' ? -1 : 1
      const leftTime = left.updatedAt ?? 0
      const rightTime = right.updatedAt ?? 0
      if (leftTime !== rightTime) {
        return (leftTime - rightTime) * direction
      }
    }
    const leftPage = left.pageNumber ?? Number.POSITIVE_INFINITY
    const rightPage = right.pageNumber ?? Number.POSITIVE_INFINITY
    if (leftPage !== rightPage) {
      return leftPage - rightPage
    }
    return (left.createdAt ?? 0) - (right.createdAt ?? 0)
  })

const grouped = computed<ExplainGroup[]>(() => {
  const items = filteredMarks.value
  if (items.length === 0) {
    return []
  }
  if (!items.some((item) => item.navTitle?.trim())) {
    return [{ key: '', title: '', items: sortMarks(items, sortMode.value) }]
  }
  const buckets = new Map<string, ExplainMark[]>()
  for (const item of items) {
    const key = item.navTitle?.trim() || ''
    const list = buckets.get(key)
    if (list) {
      list.push(item)
    } else {
      buckets.set(key, [item])
    }
  }
  const groups: ExplainGroup[] = []
  let ungrouped: ExplainGroup | undefined
  for (const [key, bucket] of buckets) {
    const group: ExplainGroup = {
      key,
      title: key || t('reader.marksUngrouped', 'Ungrouped'),
      items: sortMarks(bucket, sortMode.value),
    }
    if (!key) {
      ungrouped = group
      continue
    }
    groups.push(group)
  }
  groups.sort((left, right) => {
    const leftPage = Math.min(
      ...left.items.map((item) => item.pageNumber ?? Number.POSITIVE_INFINITY),
    )
    const rightPage = Math.min(
      ...right.items.map((item) => item.pageNumber ?? Number.POSITIVE_INFINITY),
    )
    return leftPage - rightPage
  })
  if (ungrouped) {
    groups.push(ungrouped)
  }
  return groups
})

const isFilterEmpty = computed(() => Boolean(keyword.value.trim()))
const isTrulyEmpty = computed(() => marks.value.length === 0 && !isFilterEmpty.value)
const emptyMessage = computed(() => {
  if (isFilterEmpty.value) {
    return t('reader.explainsFilterEmpty', 'No explanations match the filters')
  }
  return t('reader.explainsEmpty', 'No explanations')
})

const closeSortMenu = () => {
  sortMenuOpen.value = false
}

const closeSearch = () => {
  searchOpen.value = false
}

const toggleSearch = async () => {
  searchOpen.value = !searchOpen.value
  if (searchOpen.value) {
    closeSortMenu()
    await syncSearchMenuPosition({ maxHeight: 56 })
    searchInputEl.value?.focus()
  }
}

const toggleSortMenu = async () => {
  closeSearch()
  sortMenuOpen.value = !sortMenuOpen.value
  if (sortMenuOpen.value) {
    await syncSortMenuPosition({ maxHeight: 180 })
  }
}

const applySort = (mode: MarkSortMode) => {
  sortMode.value = mode
  closeSortMenu()
}

const isSortActive = (option: SortOption) => sortMode.value === option.mode

const syncStickyTitle = () => {
  const scroller = listRoot.value
  if (!scroller || grouped.value.length === 0) {
    stickyTitle.value = ''
    return
  }
  const headers = Array.from(scroller.querySelectorAll<HTMLElement>('[data-explain-group]'))
  const top = scroller.getBoundingClientRect().top
  let current = ''
  for (const header of headers) {
    if (header.getBoundingClientRect().top <= top + 1) {
      current = header.dataset.explainGroup ?? ''
    }
  }
  stickyTitle.value = current
}

const loadMarks = async () => {
  const seq = ++loadSeq
  const id = simpleId.value
  if (!id) {
    marks.value = []
    loading.value = false
    return
  }
  if (marks.value.length === 0) {
    loading.value = true
  }
  const nextMarks = await listExplainMarks(id)
  if (seq !== loadSeq) {
    return
  }
  marks.value = nextMarks
  loading.value = false
  await nextTick()
  syncStickyTitle()
}

const onDataChange = (payload: { dataType?: string }) => {
  if (payload?.dataType !== 'explain') {
    return
  }
  void loadMarks()
}

useHistoryLayer(sortMenuOpen, closeSortMenu)
useHistoryLayer(searchOpen, closeSearch)

useDismissOnOutside({
  isOpen: sortMenuOpen,
  getRoots: () => [sortMenuRoot.value, sortMenuEl.value],
  onDismiss: closeSortMenu,
})

useDismissOnOutside({
  isOpen: searchOpen,
  getRoots: () => [searchMenuRoot.value, searchMenuEl.value],
  onDismiss: closeSearch,
})

watch(
  () => props.reader,
  (reader, previous) => {
    previous?.events.off(EventNames.DataChange, onDataChange)
    reader?.events.on(EventNames.DataChange, onDataChange)
    void loadMarks()
  },
  { immediate: true },
)

watch(simpleId, () => {
  void loadMarks()
})

onBeforeUnmount(() => {
  props.reader?.events.off(EventNames.DataChange, onDataChange)
})
</script>

<template>
  <div class="flex h-full min-h-0 flex-col">
    <header
      v-if="marks.length > 0"
      class="mx-3 mt-1.5 mb-1 flex h-8 shrink-0 items-center justify-between gap-2 rounded-md bg-muted/40 px-2 text-sm"
    >
      <span
        class="min-w-0 tabular-nums text-sm text-muted-foreground ms-2"
        :aria-label="t('reader.marksTabExplain', 'Explanations')"
      >
        {{ filteredMarks.length }}
      </span>
      <div class="flex shrink-0 items-center gap-1 text-muted-foreground">
        <div ref="searchMenuRoot" class="relative">
          <Button
            size="icon-sm"
            :variant="searchOpen || Boolean(keyword.trim()) ? 'secondary' : 'ghost'"
            type="button"
            class="size-7 text-muted-foreground"
            :title="t('reader.searchExplains', 'Filter explanations')"
            :aria-label="t('reader.searchExplains', 'Filter explanations')"
            :aria-expanded="searchOpen"
            @click="toggleSearch"
          >
            <Search class="size-3.5" :class="keyword.trim() ? 'text-primary' : ''" />
          </Button>
          <Teleport
            v-if="searchRootEl"
            :to="searchRootEl"
          >
            <Transition name="pop-scale">
            <div
              v-if="searchOpen"
              ref="searchMenuEl"
              :class="popFromTriggerClass(searchMenuAbove)"
              class="z-20 w-56 overflow-hidden rounded-md border bg-popover shadow-md"
              data-reader-overlay
              :dir="searchTriggerDir"
              :style="searchMenuStyle"
            >
              <div class="flex items-center gap-1 px-2 py-1.5">
                <Search class="size-4 shrink-0 text-muted-foreground" />
                <input
                  ref="searchInputEl"
                  v-model="keyword"
                  type="search"
                  spellcheck="false"
                  class="h-8 min-w-0 flex-1 appearance-none bg-transparent text-sm outline-none"
                  :placeholder="t('reader.searchExplainsHint', 'Filter {count} explanations', { count: marks.length })"
                  :aria-label="t('reader.searchExplains', 'Filter explanations')"
                >
              </div>
            </div>
            </Transition>
          </Teleport>
        </div>
        <div ref="sortMenuRoot" class="relative">
          <Button
            size="icon-sm"
            :variant="sortMenuOpen ? 'secondary' : 'ghost'"
            type="button"
            class="size-7 text-muted-foreground"
            :title="t('reader.sortMarks', 'Sort')"
            :aria-label="t('reader.sortMarks', 'Sort')"
            :aria-expanded="sortMenuOpen"
            @click="toggleSortMenu"
          >
            <ArrowUpDown class="size-3.5" />
          </Button>
          <Teleport
            v-if="sortRootEl"
            :to="sortRootEl"
          >
            <Transition name="pop-scale">
            <div
              v-if="sortMenuOpen"
              ref="sortMenuEl"
              :class="popFromTriggerClass(sortMenuAbove)"
              class="z-20 flex min-w-32 flex-col rounded-md border bg-popover px-2.5 py-3.5 gap-1.5 shadow-md"
              data-reader-overlay
              :dir="sortTriggerDir"
              :style="sortMenuStyle"
              role="menu"
            >
              <button
                v-for="option in sortOptions"
                :key="option.mode"
                type="button"
                class="rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent"
                :class="isSortActive(option) ? 'bg-primary/80 text-primary-foreground hover:bg-primary' : ''"
                role="menuitemradio"
                :aria-checked="isSortActive(option)"
                @click="applySort(option.mode)"
              >
                {{ option.label }}
              </button>
            </div>
            </Transition>
          </Teleport>
        </div>
      </div>
    </header>
    <div
      ref="listRoot"
      class="relative flex min-h-0 flex-1 flex-col overflow-y-auto"
      :class="Theme.customScrollerClassName"
      @scroll.passive="syncStickyTitle"
    >
      <h3
        v-if="stickyTitle"
        class="pointer-events-none absolute inset-x-0 top-0 z-[2] bg-card px-3 py-1.5 text-xs font-normal text-muted-foreground"
      >
        {{ stickyTitle }}
      </h3>
      <p
        v-if="loading"
        class="flex flex-1 items-center justify-center px-3 py-6 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.loadingExplains', 'Loading explanations…') }}
      </p>
      <div
        v-else-if="filteredMarks.length === 0"
        class="flex flex-1 flex-col items-center justify-center gap-1 px-3 py-6 text-center"
      >
        <p class="text-sm text-muted-foreground">
          {{ emptyMessage }}
        </p>
        <p v-if="isTrulyEmpty" class="text-xs text-muted-foreground/80">
          {{ t('reader.explainsEmptyHint', 'All explanations in this document will appear here') }}
        </p>
      </div>
      <div v-else class="pb-1">
        <template v-for="group in grouped" :key="group.key || '__ungrouped__'">
          <h3
            v-if="group.title"
            class="bg-card px-3 py-1.5 text-xs font-normal text-muted-foreground"
            :data-explain-group="group.title"
          >
            {{ group.title }}
          </h3>
          <ExplainListItem
            v-for="(item, index) in group.items"
            :key="item.markId"
            :mark="item"
            :reader="props.reader"
            :hide-divider="index === group.items.length - 1"
            @deleted="loadMarks"
            @navigated="emit('navigated')"
          />
        </template>
      </div>
    </div>
  </div>
</template>
