<script setup lang="ts">
import { Bookmark, Library, Search } from '@lucide/vue'
import { useLocale } from '@/i18n'

defineProps<{
  canSearch: boolean
  showSearch: boolean
  isBookmarked: boolean
  canAddToShelf?: boolean
}>()

const emit = defineEmits<{
  find: []
  bookmark: []
  'add-to-shelf': []
}>()

const { t } = useLocale()
const menuItemClass =
  'flex items-center gap-2 rounded px-2 py-1.5 text-start text-sm hover:bg-accent whitespace-nowrap'
const menuItemActiveClass = 'bg-secondary text-secondary-foreground hover:bg-secondary'
const menuIconClass = 'size-4 shrink-0 stroke-[1.5] text-muted-foreground'
</script>

<template>
  <div class="flex w-[fit-content] flex-col gap-1 rounded-md border bg-popover p-2.5 py-3 shadow-md">
    <button
      v-if="canAddToShelf"
      :class="menuItemClass"
      type="button"
      data-id="add-opened-book-to-shelf"
      @click="emit('add-to-shelf')"
    >
      <Library :class="menuIconClass" />
      {{ t('bookshelf.addOpenedBookConfirm', 'Add to shelf') }}
    </button>
    <button
      v-if="canSearch"
      :class="[menuItemClass, showSearch ? menuItemActiveClass : '']"
      type="button"
      @click="emit('find')"
    >
      <Search :class="menuIconClass" />
      {{ t('reader.findInDocument', 'Find in document') }}
    </button>
    <button
      :class="[menuItemClass, isBookmarked ? 'text-primary' : '']"
      type="button"
      @click="emit('bookmark')"
    >
      <Bookmark :class="[menuIconClass, isBookmarked ? 'fill-current' : '']" />
      {{ t('reader.bookmark', 'Bookmark') }}
    </button>
    <slot />
  </div>
</template>
