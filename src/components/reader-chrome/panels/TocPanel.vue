<script setup lang="ts">
import type { NavPoint, Reader } from '@foxycape/core/kernal'
import { EventNames, Theme } from '@foxycape/core/kernal'
import type { Swiper as SwiperInstance } from 'swiper'
import { Swiper, SwiperSlide } from 'swiper/vue'
import {
  FULLTEXT_TOC_TRANSLATE_CHANGE,
  type TranslationDisplayMode,
} from '@/fulltext-translate/types'
import { ListChevronsDownUp, ListChevronsUpDown, Search } from '@lucide/vue'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { Button } from '@/components/ui/button'
import { isTouchUi } from '@/composables'
import { useLocale } from '@/i18n'
import type { BookTextDirection } from '../textDirection'
import PanelPinButtons from './PanelPinButtons.vue'
import TocTree from './TocTree.vue'
import 'swiper/css'

type LeftNavTab = 'toc' | 'thumbnails'

const props = defineProps<{
  reader: Reader | null
  showThumbnails?: boolean
  textDirection?: BookTextDirection
  fixed?: boolean
  showPin?: boolean
  fulltextEnabled?: boolean
  fulltextDisplayMode?: TranslationDisplayMode
}>()

const emit = defineEmits<{
  navigate: []
  goto: [navPoint: NavPoint]
  close: []
  toggleFixed: []
}>()

const { t } = useLocale()
const bookTextDir = computed(() => props.textDirection ?? 'ltr')
const canSwipeTabs = isTouchUi()
const tabs: LeftNavTab[] = ['toc', 'thumbnails']
const currentTab = ref<LeftNavTab>('toc')
const swiperInstance = ref<SwiperInstance | null>(null)
const showThumbnails = computed(() => props.showThumbnails === true)
const nodes = ref<NavPoint[]>([])
/** Actual located nav point key from reading position. */
const activeKey = ref('')
/** Visible highlight key; may be an ancestor when active node is inside a collapsed folder. */
const selectedKey = ref('')
const expandedKeys = ref<string[]>([])
const listEl = ref<HTMLElement | null>(null)
const searchOpen = ref(false)
const keyword = ref('')
const tocTranslateVersion = ref(0)
const searchInputEl = ref<HTMLInputElement | null>(null)
const hasNestedMenus = computed(() =>
  nodes.value.some((node) => (node.children?.length ?? 0) > 0),
)

const collectExpandableKeys = (list: NavPoint[], keys: string[] = []): string[] => {
  for (const node of list) {
    if ((node.children?.length ?? 0) > 0) {
      keys.push(node.key)
      collectExpandableKeys(node.children, keys)
    }
  }
  return keys
}

const expandableKeys = computed(() => collectExpandableKeys(nodes.value))

const isAllExpanded = computed(() => {
  const keys = expandableKeys.value
  if (keys.length === 0) {
    return false
  }
  const expanded = new Set(expandedKeys.value)
  return keys.every((key) => expanded.has(key))
})

const isFilteringToc = computed(() => searchOpen.value && keyword.value.trim().length > 0)

const hasFilteredResults = computed(() => {
  const query = keyword.value.trim().toLowerCase()
  if (!query) {
    return true
  }
  const walk = (list: NavPoint[]): boolean =>
    list.some((node) => {
      const text = `${node.title || node.url || ''} ${node.translatedTitle || ''}`.toLowerCase()
      return text.includes(query) || walk(node.children ?? [])
    })
  return walk(nodes.value)
})

const showTocToolbar = computed(() =>
  nodes.value.length > 0 && (!showThumbnails.value || currentTab.value === 'toc'),
)

const tocListClass = computed(() => [
  'min-h-0 overflow-auto py-2 pe-2',
  showThumbnails.value ? 'h-full' : 'flex-1',
  hasNestedMenus.value && !isFilteringToc.value ? 'ps-0' : 'ps-2',
  Theme.customScrollerClassName,
])

const tabIndex = (tab: LeftNavTab) => tabs.indexOf(tab)

const initialSlide = Math.max(0, tabIndex(currentTab.value))

const slideToTab = (tab: LeftNavTab, speed?: number) => {
  const index = tabIndex(tab)
  const swiper = swiperInstance.value
  if (index < 0 || !swiper || swiper.activeIndex === index) {
    return
  }
  swiper.slideTo(index, speed)
}

const selectTab = (tab: LeftNavTab) => {
  if (currentTab.value !== tab) {
    currentTab.value = tab
  }
  slideToTab(tab)
}

const onSwiper = (swiper: SwiperInstance) => {
  swiperInstance.value = swiper
  slideToTab(currentTab.value, 0)
}

const onSlideChange = (swiper: SwiperInstance) => {
  const tab = tabs[swiper.activeIndex]
  if (!tab || tab === currentTab.value) {
    return
  }
  currentTab.value = tab
}

const closeSearch = () => {
  searchOpen.value = false
  keyword.value = ''
}

const openSearch = async () => {
  searchOpen.value = true
  await nextTick()
  searchInputEl.value?.focus()
}

const onSearchKeydown = (evt: KeyboardEvent) => {
  if (evt.isComposing || evt.keyCode === 229) {
    return
  }
  if (evt.key === 'Escape') {
    evt.preventDefault()
    closeSearch()
  }
}

const findTopNavPoints = (navPoints: NavPoint[]) => {
  let roots = navPoints
  while (roots.length === 1 && (roots[0]?.children?.length ?? 0) > 0) {
    roots = roots[0]!.children
  }
  return roots
}

const collectAncestorKeys = (list: NavPoint[], key: string, ancestors: string[] = []): string[] | null => {
  for (const node of list) {
    if (node.key === key) {
      return ancestors
    }
    if ((node.children?.length ?? 0) > 0) {
      const found = collectAncestorKeys(node.children, key, [...ancestors, node.key])
      if (found) {
        return found
      }
    }
  }
  return null
}

/** Walk up until the node is visible (all ancestors expanded, or root). */
const resolveVisibleKey = (key: string) => {
  if (!key) {
    return ''
  }
  const ancestors = collectAncestorKeys(nodes.value, key)
  if (!ancestors) {
    return ''
  }
  const chain = [...ancestors, key]
  let index = chain.length - 1
  while (index > 0) {
    const parentKey = chain[index - 1]
    if (parentKey && expandedKeys.value.includes(parentKey)) {
      break
    }
    index -= 1
  }
  return chain[index] ?? ''
}

const updateSelectedFromActive = () => {
  selectedKey.value = resolveVisibleKey(activeKey.value)
}

const expandActiveAncestors = () => {
  if (!activeKey.value) {
    return
  }
  const ancestors = collectAncestorKeys(nodes.value, activeKey.value)
  if (!ancestors?.length) {
    return
  }
  const next = new Set(expandedKeys.value)
  let changed = false
  for (const key of ancestors) {
    if (!next.has(key)) {
      next.add(key)
      changed = true
    }
  }
  if (changed) {
    expandedKeys.value = [...next]
  }
}

const toggleExpandAll = () => {
  if (isAllExpanded.value) {
    expandedKeys.value = []
  }
  else {
    expandedKeys.value = collectExpandableKeys(nodes.value)
  }
  updateSelectedFromActive()
}

const findSelectedItem = (root: HTMLElement) => {
  const key = selectedKey.value
  if (!key) {
    return null
  }
  const escapedKey = typeof CSS !== 'undefined' && CSS.escape ? CSS.escape(key) : key
  const el = root.querySelector(`[data-toc-key="${escapedKey}"]`)
  return el instanceof HTMLElement ? el : null
}

let supportsScrollIntoViewBlock: boolean | undefined

const detectScrollIntoViewBlock = () => {
  if (supportsScrollIntoViewBlock !== undefined) {
    return supportsScrollIntoViewBlock
  }
  if (typeof document === 'undefined' || typeof Element === 'undefined') {
    supportsScrollIntoViewBlock = false
    return false
  }
  let supported = false
  try {
    const probe = document.createElement('div')
    probe.scrollIntoView({
      get block(): ScrollLogicalPosition {
        supported = true
        return 'center'
      },
    })
  }
  catch {
    supported = false
  }
  supportsScrollIntoViewBlock = supported
  return supported
}

const canUseCenterScroll = (root: HTMLElement | null) => {
  if (!root || !detectScrollIntoViewBlock()) {
    return false
  }
  const overflowY = getComputedStyle(root).overflowY
  return overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay'
}

const resolveScrollAlign = (preferCenter: boolean): 'center' | 'nearest' => {
  if (preferCenter && canUseCenterScroll(listEl.value)) {
    return 'center'
  }
  return 'nearest'
}

const computeScrollTop = (root: HTMLElement, el: HTMLElement, align: 'center' | 'nearest') => {
  const rootHeight = root.clientHeight
  if (rootHeight <= 0) {
    return null
  }
  const maxScroll = Math.max(0, root.scrollHeight - rootHeight)
  if (maxScroll === 0) {
    return null
  }
  const rootRect = root.getBoundingClientRect()
  const elRect = el.getBoundingClientRect()
  let delta = 0
  if (align === 'center') {
    delta = (elRect.top + elRect.height / 2) - (rootRect.top + rootHeight / 2)
  }
  else if (elRect.top < rootRect.top) {
    delta = elRect.top - rootRect.top
  }
  else if (elRect.bottom > rootRect.bottom) {
    delta = elRect.bottom - rootRect.bottom
  }
  else {
    return null
  }
  return Math.min(maxScroll, Math.max(0, root.scrollTop + delta))
}

const scrollSelectedIntoView = (align: 'center' | 'nearest', behavior: ScrollBehavior = 'auto') => {
  const root = listEl.value
  if (!root) {
    return
  }
  const el = findSelectedItem(root)
  if (!el) {
    return
  }
  const nextTop = computeScrollTop(root, el, align)
  if (nextTop == null || nextTop === root.scrollTop) {
    return
  }
  if (behavior === 'smooth' && typeof root.scrollTo === 'function') {
    try {
      root.scrollTo({ top: nextTop, behavior: 'smooth' })
      return
    }
    catch {
      // Some environments reject smooth scroll options; fall back to an instant jump.
    }
  }
  root.scrollTop = nextTop
}

const revealSelected = async (align: 'center' | 'nearest', behavior: ScrollBehavior = 'auto') => {
  await nextTick()
  const root = listEl.value
  if (root && root.clientHeight <= 0) {
    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve())
    })
  }
  scrollSelectedIntoView(align, behavior)
}

let hasAlignedOnShow = false
let pendingScrollBehavior: ScrollBehavior = 'auto'

const loadNav = async () => {
  const parser = props.reader?.getFileParser()
  if (!parser) {
    nodes.value = []
    expandedKeys.value = []
    selectedKey.value = ''
    return
  }
  const nav = await parser.getNav()
  nodes.value = findTopNavPoints(nav.navPoints ?? [])
  updateSelectedFromActive()
}

const refreshCurrent = async () => {
  const renderer = props.reader?.getRenderer() as {
    navPointProvider?: { getCurrentNavPoint: () => Promise<{ key?: string } | undefined> }
  } | undefined
  if (!renderer?.navPointProvider) {
    return
  }
  const current = await renderer.navPointProvider.getCurrentNavPoint()
  activeKey.value = current?.key ?? ''
  updateSelectedFromActive()
}

const onSelect = (navPoint: NavPoint) => {
  emit('goto', navPoint)
  activeKey.value = navPoint.key
  updateSelectedFromActive()
  emit('navigate')
}

const onToggle = (navPoint: NavPoint) => {
  const isExpanding = !expandedKeys.value.includes(navPoint.key)
  const previousSelected = selectedKey.value
  const next = new Set(expandedKeys.value)
  if (isExpanding) {
    next.add(navPoint.key)
  }
  else {
    next.delete(navPoint.key)
  }
  expandedKeys.value = [...next]
  const nextSelected = resolveVisibleKey(activeKey.value)
  if (isExpanding && nextSelected && nextSelected !== previousSelected) {
    pendingScrollBehavior = 'smooth'
  }
  selectedKey.value = nextSelected
}

const onProgress = () => {
  void refreshCurrent()
}

const onTocTranslateChange = () => {
  tocTranslateVersion.value += 1
}

watch(
  () => props.reader,
  async (reader, previous) => {
    previous?.events.off(EventNames.ProgressChange, onProgress)
    previous?.events.off(EventNames.PageChange, onProgress)
    previous?.events.off(FULLTEXT_TOC_TRANSLATE_CHANGE, onTocTranslateChange)
    closeSearch()
    if (!reader) {
      nodes.value = []
      activeKey.value = ''
      selectedKey.value = ''
      expandedKeys.value = []
      hasAlignedOnShow = false
      return
    }
    reader.events.on(EventNames.ProgressChange, onProgress)
    reader.events.on(EventNames.PageChange, onProgress)
    reader.events.on(FULLTEXT_TOC_TRANSLATE_CHANGE, onTocTranslateChange)
    await loadNav()
    await refreshCurrent()
    expandActiveAncestors()
    updateSelectedFromActive()
  },
  { immediate: true },
)

watch(selectedKey, () => {
  if (!selectedKey.value) {
    return
  }
  const behavior = pendingScrollBehavior
  pendingScrollBehavior = 'auto'
  const preferCenter = !hasAlignedOnShow || behavior === 'smooth'
  hasAlignedOnShow = true
  void revealSelected(resolveScrollAlign(preferCenter), behavior)
})

watch(showThumbnails, (enabled) => {
  if (!enabled) {
    currentTab.value = 'toc'
    swiperInstance.value = null
  }
})

watch(currentTab, (tab) => {
  if (tab !== 'toc') {
    closeSearch()
  }
})

onBeforeUnmount(() => {
  props.reader?.events.off(EventNames.ProgressChange, onProgress)
  props.reader?.events.off(EventNames.PageChange, onProgress)
  props.reader?.events.off(FULLTEXT_TOC_TRANSLATE_CHANGE, onTocTranslateChange)
})

const tabClass = (tab: LeftNavTab) =>
  currentTab.value === tab
    ? 'text-foreground font-semibold'
    : 'text-muted-foreground font-normal hover:text-foreground'
</script>

<template>
  <aside class="flex h-full min-h-0 flex-col overflow-hidden bg-card">
    <header
      class="flex h-10 shrink-0 items-center gap-1 border-b px-2 text-sm font-medium"
    >
      <template v-if="searchOpen">
        <div class="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-md bg-muted/40 px-2">
          <Search class="size-3.5 shrink-0 text-muted-foreground" />
          <input
            ref="searchInputEl"
            v-model="keyword"
            type="text"
            spellcheck="false"
            autocomplete="off"
            class="h-8 min-w-0 flex-1 appearance-none bg-transparent text-sm font-normal outline-none"
            :placeholder="t('reader.searchTocPlaceholder', 'Filter contents')"
            :aria-label="t('reader.searchToc', 'Filter contents')"
            @keydown="onSearchKeydown"
          >
        </div>
        <Button
          variant="ghost"
          type="button"
          size="xs"
          class="h-8 shrink-0 px-2 font-normal"
          @click="closeSearch"
        >
          {{ t('reader.cancel', 'Cancel') }}
        </Button>
      </template>
      <template v-else>
        <div class="flex h-full min-w-0 flex-1 items-center gap-3 ps-1">
          <template v-if="showThumbnails">
            <button
              type="button"
              class="h-full"
              :class="tabClass('toc')"
              @click="selectTab('toc')"
            >
              {{ t('reader.toc', 'Contents') }}
            </button>
            <button
              type="button"
              class="h-full"
              :class="tabClass('thumbnails')"
              @click="selectTab('thumbnails')"
            >
              {{ t('reader.thumbnails', 'Thumbnails') }}
            </button>
          </template>
          <span v-else>{{ t('reader.toc', 'Contents') }}</span>
        </div>
        <div
          v-if="showTocToolbar"
          class="flex shrink-0 items-center gap-1"
        >
          <Button
            v-if="hasNestedMenus"
            size="icon-sm"
            variant="ghost"
            type="button"
            class="size-7 text-muted-foreground"
            :title="isAllExpanded
              ? t('reader.tocCollapseAll', 'Collapse all')
              : t('reader.tocExpandAll', 'Expand all')"
            :aria-label="isAllExpanded
              ? t('reader.tocCollapseAll', 'Collapse all')
              : t('reader.tocExpandAll', 'Expand all')"
            :aria-pressed="isAllExpanded"
            @click="toggleExpandAll"
          >
            <ListChevronsDownUp v-if="isAllExpanded" class="size-3.5 text-muted-foreground" />
            <ListChevronsUpDown v-else class="size-3.5 text-muted-foreground" />
          </Button>
          <Button
            size="icon-sm"
            variant="ghost"
            type="button"
            class="size-7 text-muted-foreground"
            :title="t('reader.searchToc', 'Filter contents')"
            :aria-label="t('reader.searchToc', 'Filter contents')"
            @click="openSearch"
          >
            <Search class="size-3.5 text-muted-foreground" />
          </Button>
        </div>
      </template>
      <PanelPinButtons
        v-if="!searchOpen"
        :fixed="fixed"
        :show-pin="showPin"
        @close="emit('close')"
        @toggle-fixed="emit('toggleFixed')"
      />
    </header>
    <div
      v-if="showThumbnails"
      class="relative min-h-0 flex-1 overflow-hidden"
    >
      <swiper
        :key="bookTextDir"
        class="toc-panel__swiper h-full min-h-0"
        :dir="bookTextDir"
        :initial-slide="initialSlide"
        :allow-touch-move="canSwipeTabs"
        :simulate-touch="false"
        :nested="true"
        :threshold="12"
        :observer="true"
        :observe-parents="true"
        @swiper="onSwiper"
        @slide-change="onSlideChange"
      >
        <swiper-slide
          class="toc-panel__slide"
          :aria-hidden="currentTab !== 'toc'"
          :inert="currentTab !== 'toc'"
        >
          <div
            ref="listEl"
            :class="tocListClass"
          >
            <p
              v-if="nodes.length === 0"
              class="px-2 py-6 text-center text-sm text-muted-foreground"
            >
              {{ t('reader.tocEmpty', 'No contents') }}
            </p>
            <p
              v-else-if="isFilteringToc && !hasFilteredResults"
              class="px-2 py-6 text-center text-sm text-muted-foreground"
            >
              {{ t('reader.tocSearchEmpty', 'No matching contents') }}
            </p>
            <TocTree
              v-else
              :nodes="nodes"
              :selected-key="selectedKey"
              :expanded-keys="expandedKeys"
              :show-expander="hasNestedMenus && !isFilteringToc"
              :keyword="keyword"
              :force-expand="isFilteringToc"
              :fulltext-enabled="fulltextEnabled"
              :fulltext-display-mode="fulltextDisplayMode"
              :label-version="tocTranslateVersion"
              @select="onSelect"
              @toggle="onToggle"
            />
          </div>
        </swiper-slide>
        <swiper-slide
          class="toc-panel__slide"
          :aria-hidden="currentTab !== 'thumbnails'"
          :inert="currentTab !== 'thumbnails'"
        >
          <slot
            name="thumbnails"
            :active="currentTab === 'thumbnails'"
          />
        </swiper-slide>
      </swiper>
    </div>
    <div
      v-else
      ref="listEl"
      :class="tocListClass"
    >
      <p
        v-if="nodes.length === 0"
        class="px-2 py-6 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.tocEmpty', 'No contents') }}
      </p>
      <p
        v-else-if="isFilteringToc && !hasFilteredResults"
        class="px-2 py-6 text-center text-sm text-muted-foreground"
      >
        {{ t('reader.tocSearchEmpty', 'No matching contents') }}
      </p>
      <TocTree
        v-else
        :nodes="nodes"
        :selected-key="selectedKey"
        :expanded-keys="expandedKeys"
        :show-expander="hasNestedMenus && !isFilteringToc"
        :keyword="keyword"
        :force-expand="isFilteringToc"
        :fulltext-enabled="fulltextEnabled"
        :fulltext-display-mode="fulltextDisplayMode"
        :label-version="tocTranslateVersion"
        @select="onSelect"
        @toggle="onToggle"
      />
    </div>
  </aside>
</template>

<style scoped>
.toc-panel__swiper {
  width: 100%;
}

.toc-panel__swiper :deep(.swiper-wrapper),
.toc-panel__swiper :deep(.swiper-slide) {
  height: 100%;
}

.toc-panel__slide {
  overflow: hidden;
}
</style>
