<script setup lang="ts">
import { nextTick, ref } from 'vue'
import { Copy, MapPin, MoreHorizontal, RefreshCw, Trash2 } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { popFromTriggerClass, shouldPlaceMenuAbove, useDismissOnOutside, useHistoryLayer } from '@/composables'
import { useLocale } from '@/i18n'

const props = defineProps<{
  align?: 'start' | 'end'
  generating?: boolean
  canGotoOriginal?: boolean
  canCopyText?: boolean
  canCopyMarkdown?: boolean
  showRegenerate?: boolean
}>()

const emit = defineEmits<{
  goto: []
  'copy-text': []
  'copy-markdown': []
  delete: []
  regenerate: []
}>()

const { t } = useLocale()
const MENU_GAP_PX = 4
const MENU_ITEM_HEIGHT_PX = 32
const MENU_PADDING_PX = 12
const MENU_DIVIDER_PX = 9
const menuOpen = ref(false)
const menuAbove = ref(false)
const menuRoot = ref<HTMLElement | null>(null)
const menuEl = ref<HTMLElement | null>(null)

const closeMenu = () => {
  menuOpen.value = false
}

const estimateMenuHeight = () => {
  let items = 1
  if (props.canGotoOriginal) {
    items += 1
  }
  if (props.canCopyMarkdown) {
    items += 1
  }
  if (props.showRegenerate) {
    items += 1
  }
  return MENU_PADDING_PX + items * MENU_ITEM_HEIGHT_PX + (props.showRegenerate ? MENU_DIVIDER_PX : 0)
}

const toggleMenu = async () => {
  if (menuOpen.value) {
    closeMenu()
    return
  }
  menuAbove.value = shouldPlaceMenuAbove(menuRoot.value, estimateMenuHeight(), MENU_GAP_PX)
  menuOpen.value = true
  await nextTick()
  const menuHeight = menuEl.value?.getBoundingClientRect().height
  if (menuHeight) {
    menuAbove.value = shouldPlaceMenuAbove(menuRoot.value, menuHeight, MENU_GAP_PX)
  }
}

useHistoryLayer(menuOpen, closeMenu)
useDismissOnOutside({
  isOpen: menuOpen,
  getRoots: () => [menuRoot.value],
  onDismiss: closeMenu,
})

const run = (action: 'goto' | 'copy-markdown' | 'delete' | 'regenerate') => {
  closeMenu()
  if (action === 'goto') {
    emit('goto')
    return
  }
  if (action === 'copy-markdown') {
    emit('copy-markdown')
    return
  }
  if (action === 'delete') {
    emit('delete')
    return
  }
  emit('regenerate')
}

const menuItemClass =
  'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-start text-sm font-normal hover:bg-accent disabled:pointer-events-none disabled:opacity-50 whitespace-nowrap'
</script>

<template>
  <div class="flex shrink-0 items-center gap-1" :class="menuOpen ? 'z-10' : ''">
    <Button
      v-if="canCopyText"
      size="icon-xs"
      variant="ghost"
      type="button"
      class="-m-1 size-8 text-muted-foreground hover:text-foreground"
      :title="t('reader.copyAsText', 'Copy text')"
      :aria-label="t('reader.copyAsText', 'Copy text')"
      @click.stop="emit('copy-text')"
    >
      <Copy class="size-3.5" />
    </Button>
    <div ref="menuRoot" class="relative shrink-0">
      <Button
        size="icon-xs"
        :variant="menuOpen ? 'secondary' : 'ghost'"
        type="button"
        class="-m-1 size-8 text-muted-foreground hover:text-foreground"
        :title="t('reader.more', 'More')"
        :aria-label="t('reader.more', 'More')"
        :aria-expanded="menuOpen"
        @click.stop="toggleMenu"
      >
        <MoreHorizontal class="size-4" />
      </Button>
      <Transition name="pop-scale">
      <div
        v-if="menuOpen"
        ref="menuEl"
        :class="[
          'absolute z-20 flex min-w-40 flex-col rounded-md border bg-popover p-3 gap-1 text-popover-foreground shadow-md',
          popFromTriggerClass(menuAbove, props.align === 'end' ? 'end' : 'start'),
          props.align === 'end' ? 'end-0' : 'start-0',
          menuAbove ? 'bottom-full mb-1' : 'top-full mt-1',
        ]"
        role="menu"
        @pointerdown.stop
      >
      <button
        v-if="canGotoOriginal"
        type="button"
        :class="menuItemClass"
        role="menuitem"
        @click.stop="run('goto')"
      >
        <MapPin class="size-3.5 shrink-0" />
        {{ t('reader.jumpToOriginal', 'Go to original') }}
      </button>
      <button
        v-if="canCopyMarkdown"
        type="button"
        :class="menuItemClass"
        role="menuitem"
        @click.stop="run('copy-markdown')"
      >
        <svg
          class="size-3.5 shrink-0"
          viewBox="0 0 1024 1024"
          fill="currentColor"
          aria-hidden="true"
        >
          <path
            d="M796.444444 108.088889c65.991111 0 119.466667 53.475556 119.466667 119.466667v568.888888a119.466667 119.466667 0 0 1-119.466667 119.466667H227.555556A119.466667 119.466667 0 0 1 108.088889 796.444444V227.555556c0-65.991111 53.475556-119.466667 119.466667-119.466667h568.888888zM227.555556 176.355556a51.2 51.2 0 0 0-51.2 51.2v568.888888a51.2 51.2 0 0 0 51.2 51.2h568.888888a51.2 51.2 0 0 0 51.2-51.2V227.555556a51.2 51.2 0 0 0-51.2-51.2H227.555556z m286.72 425.528888h1.820444l110.136889-254.862222h62.350222v324.949334h-53.248V448.056889h-1.820444l-95.573334 223.914667h-45.966222l-95.573333-223.914667h-1.820445v223.914667H341.333333V347.022222h62.350223l110.592 254.862222z"
          />
        </svg>
        {{ t('reader.copyAsMarkdown', 'Copy Markdown') }}
      </button>
      <button
        type="button"
        :class="menuItemClass"
        role="menuitem"
        :disabled="generating"
        @click.stop="run('delete')"
      >
        <Trash2 class="size-3.5 shrink-0" />
        {{ t('reader.delete', 'Delete') }}
      </button>
      <template v-if="showRegenerate">
        <div class="my-1 h-px bg-border" />
        <button
          type="button"
          :class="menuItemClass"
          role="menuitem"
          :disabled="generating"
          @click.stop="run('regenerate')"
        >
          <RefreshCw class="size-3.5 shrink-0" />
          {{ t('reader.regenerate', 'Regenerate') }}
        </button>
      </template>
      </div>
      </Transition>
    </div>
  </div>
</template>
