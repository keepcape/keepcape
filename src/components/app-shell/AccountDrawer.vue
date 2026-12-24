<script setup lang="ts">
import { getHostContext, hasHostContext } from '@/hostContext'
import { computed } from 'vue'
import { ArrowLeft, X } from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { useAppWindowControls } from '@/composables'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores'
import { isAccountChildSection, userSectionTitles } from '@/user-center/userSectionNav'
import UserCenterPage from '@/components/user-center/UserCenterPage.vue'
import { useWindowDrag } from '@/window/windowDrag'

const { t } = useLocale()
const homeShell = useHomeShellStore()
const { onCaptionDoubleClick } = useAppWindowControls(
  hasHostContext()
    ? { appWindow: getHostContext().appWindow, device: getHostContext().device }
    : undefined,
)
const { dragAttrs, noDragAttrs } = useWindowDrag()

const showBack = computed(() => isAccountChildSection(homeShell.accountSection))
const title = computed(() => {
  const section = homeShell.accountSection
  if (section && isAccountChildSection(section)) {
    const item = userSectionTitles[section]
    return t(item.key, item.fallback)
  }
  return t('userCenter.home', 'My account')
})

const onBack = () => {
  homeShell.requestAccountRetreat()
}
</script>

<template>
  <section
    class="flex h-full min-h-0 w-full flex-col"
    data-id="account-drawer"
  >
    <header
      class="flex h-11 shrink-0 items-center gap-2 border-b border-border/60  ps-4 pe-2"
      v-bind="dragAttrs"
      data-id="account-drawer-header"
      @dblclick="onCaptionDoubleClick"
    >
      <Button
        v-if="showBack"
        type="button"
        size="icon-sm"
        variant="ghost"
        v-bind="noDragAttrs"
        data-id="account-drawer-back"
        :title="t('userCenter.back', 'Back')"
        @click="onBack"
      >
        <ArrowLeft class="size-4 rtl:-scale-x-100" />
        <span class="sr-only">{{ t('userCenter.back', 'Back') }}</span>
      </Button>
      <h2 class="min-w-0 flex-1 truncate text-sm font-medium">
        {{ title }}
      </h2>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        v-bind="noDragAttrs"
        data-id="account-drawer-close"
        :title="t('tabs.hideSidebar', 'Hide sidebar')"
        @click="homeShell.closeRailOverlay()"
      >
        <X class="size-4" />
        <span class="sr-only">{{ t('tabs.hideSidebar', 'Hide sidebar') }}</span>
      </Button>
    </header>
    <UserCenterPage
      embedded
      scope="account"
      class="min-h-0 flex-1"
    />
  </section>
</template>
