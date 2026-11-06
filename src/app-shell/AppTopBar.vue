<script setup lang="ts">
import { computed } from 'vue'
import { Maximize, Minimize } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import SidebarToggleIcon from '@/components/reader-chrome/SidebarToggleIcon.vue'
import { useAdaptiveChrome, useAppWindowControls } from '@/composables'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'
import AppWindowCaptionInset from '@/window/AppWindowCaptionInset.vue'
import AppWindowControls from '@/window/AppWindowControls.vue'

const { t } = useLocale()
const homeShell = useHomeShellStore()
const { isCoarsePointer } = useAdaptiveChrome()
const { isFullscreen, onCaptionDoubleClick, shouldShowButtons, toggleFullscreen } = useAppWindowControls()
const showFullscreen = computed(
  () => hasHostContext() && getHostContext().device.getDeviceType() === 'desktop',
)
</script>

<template>
  <header
    class="grid h-11 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 border-b ps-[max(1rem,var(--safe-l))] pe-safe-r [-webkit-app-region:drag]"
    data-id="app-top-bar"
    @dblclick="onCaptionDoubleClick"
  >
    <div class="flex items-center justify-start">
      <AppWindowCaptionInset />
      <Button
        type="button"
        :size="isCoarsePointer ? 'icon-sm' : 'icon-sm'"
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
        <SidebarToggleIcon :is-expanded="homeShell.isRailVisible" />
      </Button>
    </div>
    <div
      class="px-2 text-sm font-medium"
      data-id="home-title"
    >
      {{ t('bookshelf.title', 'Bookshelf') }}
    </div>
    <div
      class="flex h-full items-center justify-end"
      :class="showFullscreen && !shouldShowButtons ? 'pe-3' : ''"
    >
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
