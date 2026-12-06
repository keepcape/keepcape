<script setup lang="ts">
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, List, LoaderCircle, Search, X } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { Reader } from '@foxycape/core/kernal'
import { debounce, EventNames } from '@foxycape/core/kernal'
import { Button } from '@/components/ui/button'
import {
  SearchShortcutController,
  type ISearcher,
  type KeywordDescriptor,
  type SearchMatch,
  type SearchMatchOptions,
  type SearchResult,
} from '@/services/search'
import {
  canChooseFulltextTranslationText,
  resolveFulltextTextSource,
} from '@/fulltext-translate/compat/types'
import type { TranslationDisplayMode } from '@/fulltext-translate/types'
import SearchKeywordHistory from './SearchKeywordHistory.vue'
import SearchOptions from './SearchOptions.vue'
import SearchResultList from './SearchResultList.vue'

const SEARCH_DEBOUNCE_MS = 500

const props = defineProps<{
  reader: Reader
  searcher: ISearcher
  open: boolean
  isCompact?: boolean
  canFulltext?: boolean
  fulltextEnabled?: boolean
  fulltextDisplayMode?: TranslationDisplayMode
  searchInTranslation?: boolean
  quickNavTarget?: HTMLElement | null
  t: (key: string, fallback: string, vars?: Record<string, string | number>) => string
}>()

const emit = defineEmits<{
  'update:open': [value: boolean]
  'update:quickNavigator': [value: boolean]
  'update:searchInTranslation': [value: boolean]
}>()

const keyword = ref('')
const searchedKeyword = ref('')
const searching = ref(false)
const displayResults = ref(false)
const displayOptions = ref(false)
const displayQuickNavigator = ref(false)
const options = reactive<SearchMatchOptions>({
  caseSensitive: false,
  matchDiacritics: false,
  entireWord: false,
})
const searchResult = reactive<SearchResult>({
  keyword: '',
  finished: true,
  total: 0,
  index: -1,
  items: [],
})

const inputRef = ref<HTMLInputElement | null>(null)
const listRef = ref<{ scrollIntoCurrentSearchItem?: () => void } | null>(null)
const historyKeywords = ref<KeywordDescriptor[]>([])

const isCompact = computed(() => props.isCompact === true)
const showTranslationOption = computed(() => props.canFulltext === true)
const canChooseTranslationText = computed(() =>
  canChooseFulltextTranslationText(
    props.fulltextEnabled === true,
    props.fulltextDisplayMode ?? 'internal-comparison',
  ),
)
const effectiveSearchInTranslation = computed(
  () =>
    resolveFulltextTextSource(
      props.fulltextEnabled === true,
      props.fulltextDisplayMode ?? 'internal-comparison',
      props.searchInTranslation === true,
    ) === 'translation',
)
const hasQuery = computed(() => keyword.value.trim().length > 0)
const isAwaitingResults = computed(() => {
  const query = keyword.value.trim()
  if (!query) {
    return false
  }
  return searching.value || query !== searchedKeyword.value
})
const hasNoResults = computed(
  () =>
    !!searchedKeyword.value &&
    !isAwaitingResults.value &&
    searchResult.finished &&
    searchResult.total === 0,
)
const showHistoryRow = computed(() => !hasQuery.value && historyKeywords.value.length > 0)
const showNavRow = computed(
  () =>
    !isCompact.value &&
    hasQuery.value &&
    !searching.value &&
    searchResult.total > 0 &&
    searchedKeyword.value === keyword.value.trim(),
)
const showSubrow = computed(() => isCompact.value && showHistoryRow.value)
const showDesktopDropdown = computed(
  () => !isCompact.value && (showHistoryRow.value || displayResults.value),
)
const isSubrowLeaving = ref(false)
const showCompactResults = computed(
  () => isCompact.value && !displayQuickNavigator.value && (hasQuery.value || !!searchedKeyword.value),
)

const counterText = computed(() => {
  if (!searchResult.total) {
    return ''
  }
  const current = searchResult.index >= 0 ? searchResult.index + 1 : 1
  return `${current}/${searchResult.total}${searchResult.finished ? '' : '+'}`
})

const loadHistoryKeywords = async () => {
  historyKeywords.value = await props.searcher.getSearchKeywords()
}

const selectedToggleClass = 'bg-primary/20 text-primary hover:bg-primary/30'

const syncResult = (result: SearchResult) => {
  searchResult.keyword = result.keyword
  searchResult.finished = result.finished
  searchResult.total = result.total
  searchResult.index = result.index
  searchResult.items = result.items
}

const setQuickNavigator = (value: boolean) => {
  displayQuickNavigator.value = value
  emit('update:quickNavigator', value)
}

const focusInput = async () => {
  await nextTick()
  inputRef.value?.focus()
  inputRef.value?.select()
}

const clearSearch = async () => {
  searchedKeyword.value = ''
  await props.searcher.removeAll(true)
  syncResult(props.searcher.getResult())
}

const close = async () => {
  displayOptions.value = false
  displayResults.value = false
  setQuickNavigator(false)
  emit('update:open', false)
  keyword.value = ''
  await clearSearch()
}

const enterQuickSearch = () => {
  inputRef.value?.blur()
  setQuickNavigator(true)
}

const exitQuickSearch = async () => {
  setQuickNavigator(false)
  await nextTick()
  listRef.value?.scrollIntoCurrentSearchItem?.()
  inputRef.value?.blur()
}

const doSearch = async (force = false) => {
  const query = keyword.value.trim()
  if (!query) {
    await clearSearch()
    return
  }
  if (
    !force &&
    query === searchedKeyword.value &&
    searchResult.total > 0 &&
    searchResult.finished
  ) {
    return
  }
  searching.value = true
  displayOptions.value = false
  try {
    const result = await props.searcher.search({
      query,
      caseSensitive: options.caseSensitive,
      matchDiacritics: options.matchDiacritics,
      entireWord: options.entireWord,
    })
    syncResult(result)
    searchedKeyword.value = query
    if (isCompact.value) {
      displayResults.value = true
    }
  } finally {
    searching.value = false
  }
}

const scheduleSearch = debounce(() => {
  if (!props.open) {
    return
  }
  void doSearch()
}, SEARCH_DEBOUNCE_MS)

const onOptionsChange = (patch: Partial<SearchMatchOptions>) => {
  Object.assign(options, patch)
  props.searcher.setOptions(options)
  searchedKeyword.value = ''
  scheduleSearch()
}

const onSearchInTranslationChange = (value: boolean) => {
  emit('update:searchInTranslation', value)
  searchedKeyword.value = ''
  scheduleSearch()
}

const forceResearch = async () => {
  if (!props.open) {
    return
  }
  searchedKeyword.value = ''
  await doSearch(true)
}

const applyHistoryKeyword = (value: string) => {
  keyword.value = value
  void doSearch()
}

const removeHistoryKeyword = async (value: string) => {
  await props.searcher.removeSearchKeyword(value)
  await loadHistoryKeywords()
}

const afterNavigateResult = async () => {
  syncResult(props.searcher.getResult())
  await loadHistoryKeywords()
}

const gotoSearchResult = async (item: SearchMatch) => {
  await props.searcher.goto(item)
  await afterNavigateResult()
  if (isCompact.value) {
    enterQuickSearch()
  }
}

const isNavigating = ref(false)

const gotoPrevious = async () => {
  if (isNavigating.value) {
    return
  }
  isNavigating.value = true
  try {
    if (isCompact.value) {
      inputRef.value?.blur()
    }
    await props.searcher.gotoPrevious()
    await afterNavigateResult()
  } finally {
    isNavigating.value = false
  }
}

const gotoNext = async () => {
  if (isNavigating.value) {
    return
  }
  isNavigating.value = true
  try {
    if (isCompact.value) {
      inputRef.value?.blur()
    }
    await props.searcher.gotoNext()
    await afterNavigateResult()
  } finally {
    isNavigating.value = false
  }
}

const onInputKeydown = async (evt: KeyboardEvent) => {
  if (evt.isComposing || evt.keyCode === 229) {
    return
  }
  if (evt.key === 'Escape') {
    evt.preventDefault()
    await close()
    return
  }
  if (evt.key !== 'Enter' || evt.repeat) {
    return
  }
  evt.preventDefault()
  const query = keyword.value.trim()
  if (query && query === searchedKeyword.value && searchResult.total > 0) {
    await gotoNext()
    return
  }
  await doSearch()
}

const onRequestOpenFind = () => {
  if (props.open) {
    void close()
    return
  }
  emit('update:open', true)
}

const searchShortcuts = new SearchShortcutController(props.reader, {
  isOpen: () => props.open,
  toggle: onRequestOpenFind,
  close: () => {
    void close()
  },
})

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      Object.assign(options, props.searcher.getOptions())
      await loadHistoryKeywords()
      await focusInput()
      return
    }
    keyword.value = ''
    displayResults.value = false
    setQuickNavigator(false)
    await clearSearch()
  },
)

watch(keyword, (value) => {
  if (!props.open) {
    return
  }
  if (!value.trim()) {
    if (!isCompact.value) {
      displayResults.value = false
    }
    void clearSearch().then(loadHistoryKeywords)
    return
  }
  scheduleSearch()
})

watch(showNavRow, (visible) => {
  if (!visible && !isCompact.value) {
    displayResults.value = false
  }
})

onMounted(() => {
  props.reader.events.on(EventNames.RequestOpenFind, onRequestOpenFind)
  searchShortcuts.mount()
  if (props.open) {
    Object.assign(options, props.searcher.getOptions())
    void loadHistoryKeywords()
    void focusInput()
  }
})

onBeforeUnmount(() => {
  props.reader.events.off(EventNames.RequestOpenFind, onRequestOpenFind)
  searchShortcuts.unmount()
  void props.searcher.removeAll(true)
})

defineExpose({
  forceResearch,
})
</script>

<template>
  <div
    v-show="open"
    :class="[
      isCompact
        ? displayQuickNavigator
          ? 'pointer-events-none absolute inset-0 z-40'
          : 'pointer-events-auto absolute inset-0 z-40 flex flex-col bg-background'
        : 'relative ms-auto flex h-11 w-full min-w-0 max-w-[500px] shrink-0 flex-col overflow-visible',
    ]"
    :data-id="isCompact ? 'reader-search-compact' : 'reader-search-bar'"
    @keydown.stop
  >
    <div
      v-show="!displayQuickNavigator"
      class="flex items-center gap-1"
      :class="
        isCompact
          ? 'shrink-0 px-2 py-1.5 pt-safe-t'
          : [
              'my-auto h-8 w-full min-w-0 shrink-0 rounded-md px-1',
              hasNoResults ? 'outline outline-2 outline-destructive/40' : '',
            ]
      "
    >
      <Search class="size-4 shrink-0 text-muted-foreground" />
      <input
        ref="inputRef"
        v-model="keyword"
        class="h-8 min-w-0 flex-1 appearance-none bg-transparent text-sm outline-none"
        type="search"
        enterkeyhint="search"
        spellcheck="false"
        maxlength="100"
        :placeholder="t('reader.searchPlaceholder', 'Find in document')"
        :aria-label="t('reader.searchPlaceholder', 'Find in document')"
        :aria-invalid="hasNoResults || undefined"
        @keydown="onInputKeydown"
      >
      <Button
        v-if="searching"
        size="icon-sm"
        variant="ghost"
        type="button"
        disabled
        class="shrink-0"
        :aria-label="t('reader.searching', 'Finding...')"
      >
        <LoaderCircle class="size-4 animate-spin" />
      </Button>
      <SearchOptions
        v-model:open="displayOptions"
        :options="options"
        :t="t"
        :show-translation-option="showTranslationOption"
        :search-in-translation="effectiveSearchInTranslation"
        :translation-option-disabled="!canChooseTranslationText"
        @change="onOptionsChange"
        @update:search-in-translation="onSearchInTranslationChange"
      />
      <template v-if="showNavRow">
        <span class="min-w-10 shrink-0 px-1 text-xs text-muted-foreground">{{ counterText }}</span>
        <Button
          size="icon-sm"
          variant="ghost"
          type="button"
          :title="t('reader.searchPrevious', 'Previous result')"
          :disabled="searchResult.total <= 0"
          @click="gotoPrevious"
        >
          <ChevronUp />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          type="button"
          :title="t('reader.searchNext', 'Next result')"
          :disabled="searchResult.total <= 0"
          @click="gotoNext"
        >
          <ChevronDown />
        </Button>
        <Button
          size="icon-sm"
          variant="ghost"
          type="button"
          :class="displayResults ? selectedToggleClass : ''"
          :title="t('reader.searchResults', 'Results')"
          :aria-pressed="displayResults"
          :disabled="searchResult.total <= 0 && !searchedKeyword"
          @click="displayResults = !displayResults"
        >
          <List />
        </Button>
      </template>
      <Button
        size="icon-sm"
        variant="ghost"
        type="button"
        :title="t('reader.searchClose', 'Close')"
        @click="close"
      >
        <X />
      </Button>
    </div>
    <div
      v-if="isCompact"
      v-show="!displayQuickNavigator && (showSubrow || isSubrowLeaving)"
      class="relative overflow-hidden"
      :class="showSubrow || isSubrowLeaving ? 'border-t' : ''"
    >
      <Transition
        name="search-subrow"
        mode="out-in"
        @before-leave="isSubrowLeaving = true"
        @after-leave="isSubrowLeaving = false"
      >
        <SearchKeywordHistory
          v-if="showHistoryRow"
          key="history"
          :items="historyKeywords"
          :t="t"
          @select="applyHistoryKeyword"
          @remove="removeHistoryKeyword"
        />
      </Transition>
    </div>
    <Transition name="pop-scale">
    <div
      v-if="showDesktopDropdown"
      class="pop-scale pop-origin-top-end absolute end-0 top-full z-40 mt-1 w-[min(100%,20rem)] overflow-hidden rounded-md border bg-popover/95 shadow-md backdrop-blur"
      :class="hasNoResults ? 'border-destructive' : ''"
    >
      <SearchKeywordHistory
        v-if="showHistoryRow"
        :items="historyKeywords"
        :t="t"
        @select="applyHistoryKeyword"
        @remove="removeHistoryKeyword"
      />
      <SearchResultList
        v-else-if="displayResults"
        ref="listRef"
        :result="searchResult"
        :searcher="searcher"
        :searching="isAwaitingResults"
        :t="t"
        :goto-search-result="gotoSearchResult"
      />
    </div>
    </Transition>
    <SearchResultList
      v-if="isCompact && !displayQuickNavigator && showCompactResults"
      ref="listRef"
      class="min-h-0 flex-1"
      :result="searchResult"
      :searcher="searcher"
      :searching="isAwaitingResults"
      :t="t"
      :fill="true"
      :goto-search-result="gotoSearchResult"
    />
    <Teleport
      v-if="isCompact && displayQuickNavigator && quickNavTarget"
      :to="quickNavTarget"
    >
      <div
        class="pointer-events-auto absolute inset-x-0 bottom-0 z-40 col-span-full row-span-full flex h-[calc(3.5rem+var(--safe-b))] items-center justify-around border-t bg-background px-3 pb-safe-b"
        data-id="reader-search-quick-nav"
      >
        <Button
          size="icon"
          variant="ghost"
          type="button"
          :title="t('reader.searchClose', 'Close')"
          @click="close"
        >
          <X />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          type="button"
          :title="t('reader.searchBackToResults', 'Back to results')"
          @click="exitQuickSearch"
        >
          <Search />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          type="button"
          :title="t('reader.searchPrevious', 'Previous result')"
          :disabled="searchResult.total <= 0 || (searchResult.total > 1 && searchResult.index <= 0)"
          @click="gotoPrevious"
        >
          <ChevronLeft class="rtl:-scale-x-100" />
        </Button>
        <span class="min-w-12 text-center text-sm text-muted-foreground">{{ counterText }}</span>
        <Button
          size="icon"
          variant="ghost"
          type="button"
          :title="t('reader.searchNext', 'Next result')"
          :disabled="searchResult.total <= 0 || (searchResult.total > 1 && searchResult.index >= searchResult.total - 1)"
          @click="gotoNext"
        >
          <ChevronRight class="rtl:-scale-x-100" />
        </Button>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.search-subrow-enter-active,
.search-subrow-leave-active {
  transition:
    transform 0.22s ease,
    opacity 0.22s ease;
}

.search-subrow-enter-from {
  transform: translateY(-100%);
  opacity: 0;
}

.search-subrow-leave-to {
  transform: translateY(100%);
  opacity: 0;
}
</style>
