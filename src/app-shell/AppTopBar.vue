<script setup lang="ts">
import { computed } from 'vue'
import { Maximize, Minimize, Plus, Settings } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { IMPORT_LABEL_MIN_WIDTH } from '@/bookshelf/bookshelfLayout'
import { useBookshelfStore } from '@/bookshelf/useBookshelfStore'
import logoSrc from '@/assets/logo.svg?url'
import { useAppWindowControls } from '@/composables'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'
import AppWindowCaptionInset from '@/window/AppWindowCaptionInset.vue'
import AppWindowControls from '@/window/AppWindowControls.vue'

const SITE_URL = 'https://www.keepcape.com'

const props = defineProps<{
  shellWidth: number
}>()

const { t } = useLocale()
const homeShell = useHomeShellStore()
const bookshelf = useBookshelfStore()
const isWideShell = computed(
  () => props.shellWidth === 0 || props.shellWidth >= IMPORT_LABEL_MIN_WIDTH,
)
const { isFullscreen, onCaptionDoubleClick, shouldShowButtons, toggleFullscreen } = useAppWindowControls()
const showFullscreen = computed(
  () => hasHostContext() && getHostContext().device.getDeviceType() === 'desktop',
)

const onOpenSite = () => {
  if (hasHostContext()) {
    void getHostContext().urlOpener.openUrl(SITE_URL)
    return
  }
  window.open(SITE_URL, '_blank', 'noopener,noreferrer')
}
</script>

<template>
  <header
    class="grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b ps-[max(1rem,var(--safe-l))] pe-safe-r [-webkit-app-region:drag]"
    data-id="app-top-bar"
    @dblclick="onCaptionDoubleClick"
  >
    <div class="flex min-w-0 items-center justify-start">
      <AppWindowCaptionInset />
      <a
        v-if="isWideShell"
        class="flex items-center gap-1.5 text-sm [-webkit-app-region:no-drag]"
        :href="SITE_URL"
        data-id="app-brand"
        @click.prevent="onOpenSite"
      >
        <img
          class="size-4 shrink-0"
          :src="logoSrc"
          alt=""
          aria-hidden="true"
        >
        <span class="text-muted-foreground">{{ t('app.title', 'Keepcape') }}</span>
      </a>
      <div
        v-else
        class="min-w-0 truncate text-sm font-medium"
        data-id="home-title"
      >
        {{ t('bookshelf.title', 'Bookshelf') }}
      </div>
    </div>
    <div
      v-if="isWideShell"
      class="px-2 text-sm font-medium"
      data-id="home-title"
    >
      {{ t('bookshelf.title', 'Bookshelf') }}
    </div>
    <div v-else />
    <div
      class="flex h-full items-center justify-end"
      :class="showFullscreen && !shouldShowButtons ? 'pe-3' : ''"
    >
      <Button
        type="button"
        :size="isWideShell ? 'sm' : 'icon-sm'"
        :variant="isWideShell ? 'default' : 'ghost'"
        class="[-webkit-app-region:no-drag]"
        :class="isWideShell ? 'me-1 h-auto rounded-full bg-muted py-1 text-muted-foreground shadow-none hover:bg-accent hover:text-foreground' : ''"
        data-id="bookshelf-import"
        :disabled="bookshelf.isImporting"
        :title="t('bookshelf.import', 'Import')"
        aria-haspopup="dialog"
        :aria-expanded="bookshelf.isImportPanelOpen"
        @click="bookshelf.openImportPanel()"
      >
        <Plus :class="isWideShell ? 'size-4.5' : 'size-3.5'" />
        <span v-if="isWideShell">{{ t('bookshelf.import', 'Import') }}</span>
      </Button>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        class="[-webkit-app-region:no-drag]"
        data-id="toggle-user-rail"
        :title="
          homeShell.isRailVisible
            ? t('tabs.hideSidebar', 'Hide sidebar')
            : t('tabs.showSidebar', 'Show sidebar')
        "
        :aria-expanded="homeShell.isRailVisible"
        @click="homeShell.toggleRail()"
      >
        <Settings class="size-3.5" />
      </Button>
      <Button
        v-if="showFullscreen"
        type="button"
        size="icon-sm"
        variant="ghost"
        class="[-webkit-app-region:no-drag]"
        data-id="app-fullscreen"
        :aria-pressed="isFullscreen"
        :title="
          isFullscreen
            ? t('reader.exitFullscreen', 'Exit fullscreen')
            : t('reader.fullscreen', 'Fullscreen')
        "
        @click="toggleFullscreen"
      >
        <Minimize v-if="isFullscreen" class="size-3.5"/>
        <Maximize v-else class="size-3.5"/>
      </Button>
      <AppWindowControls />
    </div>
  </header>
</template>

<style scoped>
:deep(button),
:deep(input),
:deep(textarea),
:deep(select),
:deep(a) {
  -webkit-app-region: no-drag;
}
</style>
