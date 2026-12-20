<script setup lang="ts">
import { getHostContext, hasHostContext } from '@/hostContext'
import { ArrowDownToLine, Copy, Ellipsis, ImageDown, LoaderCircle, Share2, Trash2 } from '@lucide/vue'
import { PopoverContent, PopoverPortal, PopoverRoot, PopoverTrigger } from 'reka-ui'
import { ref } from 'vue'
import { Button } from '@/components/ui/button'
import { useDismissOnOutside, useHistoryLayer } from '@/composables'
import { isMobileNativeHost } from '@/export/annotationExport'
import { useLocale } from '@/i18n'

defineProps<{
  count: number
  busy?: boolean
  imageBusy?: boolean
}>()

const emit = defineEmits<{
  share: []
  saveImage: []
  copyText: []
  export: []
  delete: []
}>()

const { t } = useLocale()
const menuOpen = ref(false)

const closeMenu = () => {
  menuOpen.value = false
}

useHistoryLayer(menuOpen, closeMenu)
useDismissOnOutside({
  isOpen: menuOpen,
  getRoots: () => [
    document.querySelector<HTMLElement>('[data-annotation-export-more]'),
    document.querySelector<HTMLElement>('[data-annotation-export-more-menu]'),
  ],
  onDismiss: closeMenu,
  swallowFollowingClick: true,
})

const choose = (action: 'share' | 'saveImage' | 'export' | 'delete') => {
  closeMenu()
  switch (action) {
    case 'share':
      emit('share')
      return
    case 'saveImage':
      emit('saveImage')
      return
    case 'export':
      emit('export')
      return
    case 'delete':
      emit('delete')
      return
  }
}
</script>

<template>
  <div
    class="annotation-export-capsule pointer-events-none absolute inset-x-0 bottom-0 z-20 flex justify-center px-3 pt-2 pb-[calc(var(--safe-gutter)+var(--safe-b))]"
  >
    <div
      class="pointer-events-auto flex items-center gap-0.5 rounded-full border bg-popover/95 px-3 py-1.5 text-popover-foreground shadow-[0_-8px_24px_rgba(0,0,0,0.12)] backdrop-blur-sm"
    >
      <Button
        type="button"
        size="sm"
        variant="ghost"
        class="px-3"
        :disabled="count === 0 || busy"
        @click="emit('copyText')"
      >
        <Copy class="size-4" />
        {{ t('reader.annotationCopy', 'Copy') }}
      </Button>
      <PopoverRoot v-model:open="menuOpen">
        <PopoverTrigger as-child>
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            class="size-8"
            data-annotation-export-more
            :disabled="count === 0 || busy"
            :title="t('reader.annotationMore', 'More')"
            :aria-label="t('reader.annotationMore', 'More')"
            :aria-busy="imageBusy || undefined"
          >
            <LoaderCircle
              v-if="imageBusy"
              class="size-4 animate-spin"
            />
            <Ellipsis
              v-else
              class="size-4"
            />
          </Button>
        </PopoverTrigger>
        <PopoverPortal>
          <PopoverContent
            side="top"
            align="end"
            :side-offset="8"
            data-reader-overlay
            data-annotation-export-more-menu
            class="pointer-events-auto z-[80] flex w-max flex-col gap-2 rounded-md border bg-popover p-2 text-popover-foreground shadow-md"
          >
            <button
              type="button"
              class="flex w-full items-center gap-2 whitespace-nowrap rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted"
              @click="choose('export')"
            >
              <ArrowDownToLine class="size-4 shrink-0" />
              {{ t('reader.annotationExportMarkdown', 'Export Markdown') }}
            </button>
            <button
              v-if="isMobileNativeHost(hasHostContext() ? { device: getHostContext().device, appWindow: getHostContext().appWindow } : undefined)"
              type="button"
              class="flex w-full items-center gap-2 whitespace-nowrap rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted"
              @click="choose('share')"
            >
              <Share2 class="size-4 shrink-0" />
              {{ t('reader.annotationShareImage', 'Share image') }}
            </button>
            <button
              type="button"
              class="flex w-full items-center gap-2 whitespace-nowrap rounded-sm px-2 py-1.5 text-left text-sm hover:bg-muted"
              @click="choose('saveImage')"
            >
              <ImageDown class="size-4 shrink-0" />
              {{ t('reader.annotationSaveImage', 'Save image') }}
            </button>
            <button
              type="button"
              class="flex w-full items-center gap-2 whitespace-nowrap rounded-sm px-2 py-1.5 text-left text-sm text-destructive hover:bg-muted"
              @click="choose('delete')"
            >
              <Trash2 class="size-4 shrink-0" />
              {{ t('reader.annotationDeleteSelected', 'Delete selected') }}
            </button>
          </PopoverContent>
        </PopoverPortal>
      </PopoverRoot>
    </div>
  </div>
</template>

<style scoped>
.annotation-export-capsule {
  animation: annotation-export-capsule-up 0.24s cubic-bezier(0.4, 0, 0.2, 1);
}

@keyframes annotation-export-capsule-up {
  from {
    transform: translateY(100%);
    opacity: 0;
  }
}
</style>
