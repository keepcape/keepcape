<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import {
  ArrowLeft,
  CircleHelp,
  FileText,
  ChevronRight,
  Languages,
  LoaderCircle,
  MessageSquare,
  Newspaper,
  Star,
  Trash2,
  X,
  Info,
} from '@lucide/vue'
import { Button } from '@/components/ui/button'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useUiTextDirection } from '@/components/reader-chrome/textDirection'
import { useAdaptiveChrome, useAppWindowControls, useHistoryLayer } from '@/composables'
import AppWindowCaptionInset from '@/components/window/AppWindowCaptionInset.vue'
import { useWindowDrag } from '@/window/windowDrag'
import { useLocale } from '@/i18n'
import { useHomeShellStore } from '@/stores/useHomeShellStore'
import { canRequestAppReview } from '@/app-review/requestAppReview'
import { getHostContext, hasHostContext } from '@/hostContext'
import {
  isSettingsDrillSection,
  userSectionTitles,
} from '@/user-center/userSectionNav'
import type { AppMoreDialog, UserCenterSection } from '@/app-shell/types'
import AboutPanel from './AboutPanel.vue'
import AppSettingSelect from './AppSettingSelect.vue'
import SettingGroup from './SettingGroup.vue'
import { useAppAppearance } from './useAppAppearance'
import logoSrc from '@/assets/logo.svg?url'

type RailNavItem = {
  id: UserCenterSection
  icon: typeof CircleHelp
  label: string
  requiresLogin?: boolean
}

const UserCenterPage = defineAsyncComponent(() => import('@/components/user-center/UserCenterPage.vue'))

const props = withDefaults(
  defineProps<{
    embedded?: boolean
  }>(),
  { embedded: false },
)

const { t } = useLocale()
const homeShell = useHomeShellStore()
const { isCoarsePointer } = useAdaptiveChrome()
const { onCaptionDoubleClick, captionHostDir } = useAppWindowControls(
  hasHostContext()
    ? { appWindow: getHostContext().appWindow, device: getHostContext().device }
    : undefined,
)
const uiDir = useUiTextDirection()
const { dragAttrs, noDragAttrs } = useWindowDrag()
const wideDetailHost = ref<HTMLElement | null>(null)
const {
  settings,
  colorSchemeOptions,
  languageOptions,
  currentLanguage,
  themeIcon,
  canClearCache,
  isCacheSizeLoading,
  cacheSizeLabel,
  onSelectScheme,
  onSelectLanguage,
} = useAppAppearance({
  refreshWhen: () => homeShell.isSettingsSurfaceActive,
  locale: hasHostContext() ? getHostContext().locale : undefined,
  settingsHub: hasHostContext() ? getHostContext().settings : undefined,
  appCache: hasHostContext() ? getHostContext().services.appCache : undefined,
  fileVisitor: hasHostContext() ? getHostContext().fileVisitor : undefined,
})

const menuItemClass = (isSelected: boolean) =>
  `flex w-full min-h-8 items-center gap-3 px-3 py-1.5 text-start text-sm ${
    isSelected ? 'bg-foreground/10 font-medium hover:bg-foreground/15' : 'hover:bg-foreground/5'
  } ${isCoarsePointer.value ? 'min-h-11' : ''}`

const aboutItems = computed(
  () =>
    [
      { id: 'help' as const, icon: CircleHelp, label: t('app.help', 'Help') },
      { id: 'feedback' as const, icon: MessageSquare, label: t('userCenter.feedback', 'Feedback') },
      { id: 'legal' as const, icon: FileText, label: t('userCenter.legal', 'Service agreement') },
      { id: 'changelog' as const, icon: Newspaper, label: t('userCenter.changelog', 'What’s new') },
    ] satisfies RailNavItem[],
)

const sectionTitle = (section: UserCenterSection) => {
  const item = userSectionTitles[section]
  return t(item.key, item.fallback)
}

const menuTitle = computed(() => {
  if (homeShell.isWide || !homeShell.settingsSection) {
    return t('app.title', 'Keepcape')
  }
  return sectionTitle(homeShell.settingsSection)
})

const detailTitle = computed(() =>
  homeShell.settingsSection ? sectionTitle(homeShell.settingsSection) : '',
)

const showLogo = computed(() => homeShell.isWide || !homeShell.settingsSection)
const showMenu = computed(() => homeShell.isWide || !homeShell.settingsSection)
const isSettingsContentSection = computed(() => {
  const section = homeShell.settingsSection
  return section === 'help' || section === 'feedback' || section === 'legal' || section === 'changelog'
})

const isSectionSelected = (section: UserCenterSection) => {
  if (!homeShell.isWide) {
    return false
  }
  return homeShell.settingsSection === section
}

const onToggleSection = (section: UserCenterSection) => {
  homeShell.openUserSection(section)
}

useHistoryLayer(
  () =>
    homeShell.isWide &&
    homeShell.homeDrawer === 'settings' &&
    !!homeShell.settingsSection &&
    homeShell.settingsSection !== 'about',
  () => {
    if (homeShell.settingsSection && homeShell.settingsSection !== 'about') {
      homeShell.closeSettingsSection()
    }
  },
)

const onNav = (item: RailNavItem) => {
  if (item.requiresLogin && !(hasHostContext() && getHostContext().services.userSession.isLoggedIn())) {
    homeShell.openLogin()
    return
  }
  onToggleSection(item.id)
}

const onHeaderBack = () => {
  if (!homeShell.isWide && isSettingsDrillSection(homeShell.settingsSection)) {
    homeShell.closeSettingsSection()
    return
  }
  if (!homeShell.isWide) {
    homeShell.setMobileHomeTab('shelf')
    return
  }
  homeShell.closeRailOverlay()
}

const canRateApp = computed(() => hasHostContext() && canRequestAppReview(getHostContext()))

const onOpenDialog = (dialog: AppMoreDialog) => {
  homeShell.openMoreDialog(dialog)
}

const backLabel = computed(() =>
  homeShell.settingsSection ? t('userCenter.back', 'Back') : t('tabs.hideSidebar', 'Hide sidebar'),
)
</script>

<template>
  <aside
    class="flex h-full min-h-0 w-full"
    :class="homeShell.isWide ? 'flex-row' : 'flex-col'"
    data-id="user-rail"
  >
    <div
      class="flex min-h-0 flex-col"
      :class="
        homeShell.isWide
          ? 'w-1/3 max-w-[270px] shrink-0 border-e'
          : [
              'min-h-0 flex-1',
              props.embedded ? '' : 'pt-safe-t pb-safe-b ps-safe-l pe-safe-r',
            ]
      "
    >
      <header
        v-if="!props.embedded"
        class="flex h-11 shrink-0 items-center border-b border-border/60" v-bind="dragAttrs"
        :class="homeShell.isWide ? 'gap-1.5 px-3' : ''"
        :dir="homeShell.isWide ? undefined : captionHostDir"
        data-id="menu-panel-header"
        @dblclick="onCaptionDoubleClick"
      >
        <AppWindowCaptionInset v-if="!homeShell.isWide" />
        <div
          class="min-w-0 flex-1 items-center"
          :class="
            homeShell.isWide
              ? 'flex gap-1.5'
              : 'grid h-full grid-cols-[1fr_auto_1fr] gap-2 ps-2 pe-2'
          "
          :dir="uiDir"
        >
        <div
          v-if="!homeShell.isWide"
          class="flex h-full min-w-0 items-center justify-start" v-bind="noDragAttrs"
        >
          <Button
            type="button"
            size="icon-sm"
            variant="ghost"
            :data-id="homeShell.settingsSection ? 'user-center-back' : 'menu-close'"
            :title="backLabel"
            @click="onHeaderBack"
          >
            <ArrowLeft class="size-4 rtl:-scale-x-100" />
            <span class="sr-only">{{ backLabel }}</span>
          </Button>
        </div>
        <h2
          class="flex min-w-0 items-center gap-1.5 text-sm font-medium"
          :class="homeShell.isWide ? '' : 'justify-center px-2'"
          data-id="menu-panel-title"
        >
          <img
            v-if="showLogo"
            class="size-4 shrink-0"
            :src="logoSrc"
            alt=""
            aria-hidden="true"
            data-id="menu-panel-logo"
          >
          <span class="min-h-8 min-w-0 leading-8 truncate">{{ menuTitle }}</span>
        </h2>
        <div
          v-if="!homeShell.isWide"
          class="min-w-0"
          aria-hidden="true"
        />
        </div>
      </header>
      <div
        v-show="showMenu"
        class="flex min-h-0 flex-auto flex-col"
      >
        <div
          class="min-h-0 mb-2 flex-auto overflow-y-auto"
          :class="THIN_SCROLLBAR_CLASS"
          data-id="user-rail-menu"
        >
          <nav class="flex flex-col gap-4 px-3 py-6">
            <SettingGroup
              divider-class="divide-border/75  border border-border/75"
              :title="t('userCenter.groupApp', 'App')"
              data-id="user-rail-group-app"
            >
              <AppSettingSelect
                data-id="app-theme-select"
                variant="row"
                :label="t('app.theme', 'Theme')"
                :options="colorSchemeOptions"
                :model-value="settings.colorScheme"
                @update:model-value="onSelectScheme"
              >
                <template #icon>
                  <component
                    :is="themeIcon"
                    class="size-4 shrink-0 text-muted-foreground"
                  />
                </template>
              </AppSettingSelect>
              <AppSettingSelect
                data-id="app-language-select"
                variant="row"
                :label="t('app.language', 'Language')"
                :options="languageOptions"
                :model-value="currentLanguage"
                @update:model-value="onSelectLanguage"
              >
                <template #icon>
                  <Languages class="size-4 shrink-0 text-muted-foreground" />
                </template>
              </AppSettingSelect>
              <button
                v-if="canClearCache"
                :class="menuItemClass(false)"
                type="button"
                data-id="app-clear-cache"
                @click="onOpenDialog('clearCache')"
              >
                <Trash2 class="size-4 shrink-0 text-muted-foreground" />
                <span class="min-h-8 min-w-0 flex-1 leading-8 truncate">{{ t('app.clearCache', 'Clear cache') }}</span>
                <LoaderCircle
                  v-if="isCacheSizeLoading && !cacheSizeLabel"
                  class="size-3.5 shrink-0 animate-spin text-muted-foreground"
                  data-id="app-clear-cache-size-loading"
                />
                <span
                  v-else-if="cacheSizeLabel"
                  class="min-h-8 shrink-0 leading-8 text-xs text-muted-foreground"
                  dir="ltr"
                  data-id="app-clear-cache-size"
                >{{ cacheSizeLabel }}</span>
              </button>
            </SettingGroup>
            <SettingGroup
              divider-class="divide-border/75 border border-border/75"
              :title="t('userCenter.groupAbout', 'About')"
              data-id="user-rail-group-about"
            >
              <button
                v-for="item in aboutItems"
                :key="item.id"
                :class="menuItemClass(isSectionSelected(item.id))"
                type="button"
                :data-id="`user-rail-${item.id}`"
                @click="onNav(item)"
              >
                <component
                  :is="item.icon"
                  class="size-4 shrink-0 text-muted-foreground"
                />
                <span class="min-h-8 min-w-0 flex-1 leading-8 truncate">{{ item.label }}</span>
                <ChevronRight class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
              </button>
              
              <button
                :class="menuItemClass(isSectionSelected('about'))"
                type="button"
                data-id="user-rail-about"
                @click="onNav({ id: 'about', icon: Info, label: t('app.about', 'About') })"
              >
                <Info class="size-4 shrink-0 text-muted-foreground" />
                <span class="min-h-8 min-w-0 flex-1 leading-8 truncate">{{ t('app.about', 'About') }}</span>
                <ChevronRight class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
              </button>
             
              <button
                v-if="canRateApp"
                :class="menuItemClass(false)"
                type="button"
                data-id="app-review"
                @click="onOpenDialog('appReview')"
              >
                <Star class="size-4 shrink-0 text-muted-foreground" />
                <span class="min-h-8 min-w-0 flex-1 leading-8 truncate">{{ t('app.rateApp', 'Rate the app') }}</span>
              </button>
            </SettingGroup>
          </nav>
        </div>
      </div>
      <div
        v-if="!homeShell.isWide && homeShell.settingsSection === 'about'"
        class="flex min-h-0 flex-auto flex-col"
      >
        <AboutPanel />
      </div>
      <Teleport
        :to="wideDetailHost ?? 'body'"
        :disabled="!homeShell.isWide || !wideDetailHost"
      >
        <UserCenterPage
          v-if="isSettingsContentSection"
          scope="settings"
          embedded
          :history-active="false"
          class="min-h-0 flex-1"
        />
      </Teleport>
    </div>
    <section
      v-if="homeShell.isWide"
      class="flex min-h-0 min-w-0 flex-1 flex-col"
      data-id="menu-panel-detail"
    >
      <header
        class="flex h-11 shrink-0 items-center gap-2 border-b border-border/60 ps-4 pe-2" v-bind="dragAttrs"
        data-id="menu-detail-header"
        @dblclick="onCaptionDoubleClick"
      >
        <h2
          v-if="homeShell.settingsSection"
          class="min-w-0 flex-1 truncate text-sm font-medium"
        >
          {{ detailTitle }}
        </h2>
        <div
          v-else
          class="flex-1"
        />
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          v-bind="noDragAttrs"
          data-id="menu-close"
          :title="t('tabs.hideSidebar', 'Hide sidebar')"
          @click="homeShell.closeRailOverlay()"
        >
          <X class="size-4" />
          <span class="sr-only">{{ t('tabs.hideSidebar', 'Hide sidebar') }}</span>
        </Button>
      </header>
      <AboutPanel v-if="!homeShell.settingsSection || homeShell.settingsSection === 'about'" />
      <div
        v-else
        ref="wideDetailHost"
        class="flex min-h-0 flex-1 flex-col"
      />
    </section>
  </aside>
</template>
