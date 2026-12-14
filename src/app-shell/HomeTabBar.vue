<script setup lang="ts">
import { CircleUserRound, Library, Settings } from '@lucide/vue'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'
import type { MobileHomeTab } from '@/stores/useHomeShellStore'

const { t } = useLocale()
const homeShell = useHomeShellStore()

const tabs: { id: MobileHomeTab; icon: typeof Library }[] = [
  { id: 'shelf', icon: Library },
  { id: 'mine', icon: CircleUserRound },
  { id: 'settings', icon: Settings },
]

const labelFor = (id: MobileHomeTab) => {
  if (id === 'shelf') {
    return t('bookshelf.title', 'Bookshelf')
  }
  if (id === 'mine') {
    return t('home.tabMine', 'Me')
  }
  return t('home.tabSettings', 'Settings')
}

const onSelect = (id: MobileHomeTab) => {
  homeShell.setMobileHomeTab(id)
}
</script>

<template>
  <nav
    class="bookshelf-chrome-glass pointer-events-auto absolute inset-x-0 bottom-0 z-20 flex border-t border-border/30 pb-safe-b"
    data-id="home-tab-bar"
  >
    <button
      v-for="tab in tabs"
      :key="tab.id"
      type="button"
      class="flex h-13 min-w-0 flex-1 flex-col items-center justify-center gap-0.5"
      :class="homeShell.mobileHomeTab === tab.id ? 'text-brand-primary' : 'text-muted-foreground'"
      :data-id="`home-tab-${tab.id}`"
      :aria-current="homeShell.mobileHomeTab === tab.id ? 'page' : undefined"
      @click="onSelect(tab.id)"
    >
      <component
        :is="tab.icon"
        class="size-4"
        :stroke-width="1.75"
      />
      <span class="max-w-full truncate px-1 text-[12px] leading-none">{{ labelFor(tab.id) }}</span>
    </button>
  </nav>
</template>
