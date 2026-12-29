<script setup lang="ts">
import type { NavPoint } from '@foxycape/core/kernal'
import type { TranslationDisplayMode } from '@/fulltext-translate'
import { ChevronDown, ChevronRight } from '@lucide/vue'
import { computed } from 'vue'
import { useLocale } from '@/i18n'
import { cn } from '@/lib/utils'

const props = defineProps<{
  nodes: NavPoint[]
  selectedKey?: string
  expandedKeys: string[]
  showExpander?: boolean
  keyword?: string
  forceExpand?: boolean
  fulltextEnabled?: boolean
  fulltextDisplayMode?: TranslationDisplayMode
  labelVersion?: number
}>()

const emit = defineEmits<{
  select: [navPoint: NavPoint]
  toggle: [navPoint: NavPoint]
}>()

const { t } = useLocale()

const query = computed(() => props.keyword?.trim().toLowerCase() ?? '')

const nodeText = (node: NavPoint) =>
  `${node.title || node.url || ''} ${node.translatedTitle || ''}`.toLowerCase()

const originalTitle = (node: NavPoint) => node.title || node.url || ''

const translatedTitle = (node: NavPoint) => {
  if (!props.fulltextEnabled) {
    return ''
  }
  return node.translatedTitle || ''
}

const primaryLabel = (node: NavPoint) => {
  const translated = translatedTitle(node)
  if (translated && props.fulltextDisplayMode === 'only-translation') {
    return translated
  }
  return originalTitle(node)
}

const hasComparisonTitle = (node: NavPoint) =>
  Boolean(translatedTitle(node) && props.fulltextDisplayMode !== 'only-translation')

const isSelfMatch = (node: NavPoint) => {
  const q = query.value
  return !q || nodeText(node).includes(q)
}

const isNodeVisible = (node: NavPoint): boolean => {
  if (isSelfMatch(node)) {
    return true
  }
  return (node.children ?? []).some((child) => isNodeVisible(child))
}

const visibleNodes = computed(() => props.nodes.filter((node) => isNodeVisible(node)))

const visibleChildNodes = (node: NavPoint) => {
  if (isSelfMatch(node)) {
    return node.children
  }
  return (node.children ?? []).filter((child) => isNodeVisible(child))
}

const childKeyword = (node: NavPoint) => (isSelfMatch(node) ? '' : props.keyword)

const hasChildren = (node: NavPoint) => (node.children?.length ?? 0) > 0

const isExpanded = (node: NavPoint) =>
  props.forceExpand === true || props.expandedKeys.includes(node.key)
</script>

<template>
  <ul class="flex flex-col gap-0.5">
    <li
      v-for="node in visibleNodes"
      :key="node.key"
    >
      <div class="flex min-h-8 items-center">
        <template v-if="showExpander">
          <button
            v-if="hasChildren(node)"
            class="flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            type="button"
            :aria-expanded="isExpanded(node)"
            :aria-label="isExpanded(node)
              ? t('reader.tocCollapse', 'Collapse')
              : t('reader.tocExpand', 'Expand')"
            @click.stop="emit('toggle', node)"
          >
            <ChevronDown
              v-if="isExpanded(node)"
              class="size-3.5"
            />
            <ChevronRight
              v-else
              class="size-3.5 rtl:-scale-x-100"
            />
          </button>
          <span
            v-else
            class="size-6 shrink-0"
            aria-hidden="true"
          />
        </template>
        <button
          class="flex min-w-0 min-h-8 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-start text-sm"
          :class="cn(
            node.key === selectedKey
              ? 'text-brand-primary'
              : 'text-foreground hover:bg-muted/70',
          )"
          :data-toc-key="node.key"
          :aria-current="node.key === selectedKey ? 'location' : undefined"
          type="button"
          @click="emit('select', node)"
        >
          <span
            :key="`${node.key}:${labelVersion ?? 0}`"
            class="min-w-0 flex-1 [overflow-wrap:anywhere]"
          >
            <span class="line-clamp-2">{{ primaryLabel(node) }}</span>
            <span
              v-if="hasComparisonTitle(node)"
              class="mt-0.5 block line-clamp-2 text-xs leading-snug text-muted-foreground/70"
            >{{ translatedTitle(node) }}</span>
          </span>
          <span
            v-if="node.startPageNumber > 0"
            class="shrink-0 text-xs tabular-nums"
            :class="node.key === selectedKey ? 'text-brand-primary' : 'text-muted-foreground'"
          >
            {{ node.startPageNumber }}
          </span>
        </button>
      </div>
      <TocTree
        v-if="hasChildren(node) && isExpanded(node)"
        class="ps-4"
        :nodes="visibleChildNodes(node)"
        :selected-key="selectedKey"
        :expanded-keys="expandedKeys"
        :show-expander="showExpander"
        :keyword="childKeyword(node)"
        :force-expand="forceExpand"
        :fulltext-enabled="fulltextEnabled"
        :fulltext-display-mode="fulltextDisplayMode"
        :label-version="labelVersion"
        @select="emit('select', $event)"
        @toggle="emit('toggle', $event)"
      />
    </li>
  </ul>
</template>
