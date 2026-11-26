<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import {
  ArrowLeft,
  CircleHelp,
  CircleUserRound,
  Cloud,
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
import { formatFileSize } from '@foxycape/core/kernal/common/data'
import { Button } from '@/components/ui/button'
import { THIN_SCROLLBAR_CLASS } from '@/styles/thinScrollbar'
import { useUiTextDirection } from '@/components/reader-chrome/textDirection'
import { useAdaptiveChrome, useAppWindowControls } from '@/composables'
import AppWindowCaptionInset from '@/window/AppWindowCaptionInset.vue'
import { useWindowDrag } from '@/window/windowDrag'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useLocale } from '@/i18n'
import { useCloudSyncHealth } from '@/cloud'
import { isPaidPlanTier, resolveUserPlanTier } from '@/user-center/plans/planTypes'
import { currentUser, isLoggedIn as checkIsLoggedIn } from '@/user/userQueries'
import { useLoginSession } from '@/user/useLogin'
import { useHomeShellStore } from '@/stores/useHomeShellStore'
import { canRequestAppReview } from '@/app-review/requestAppReview'
import {
  isAccountMenuSection,
  isNestedUserSection,
  userSectionTitles,
} from '@/user-center/userSectionNav'
import type { AppMoreDialog, UserCenterSection } from './types'
import AppSettingSelect from './AppSettingSelect.vue'
import SettingGroup from './SettingGroup.vue'
import WebDownloadList from './WebDownloadList.vue'
import { useAppAppearance } from './useAppAppearance'
import logoSrc from '@/assets/logo.svg?url'

type RailNavItem = {
  id: UserCenterSection
  icon: typeof Cloud
  label: string
  requiresLogin?: boolean
}

type UserCenterHandle = {
  retreat: () => void
}

const UserCenterPage = defineAsyncComponent(() => import('@/user-center/UserCenterPage.vue'))

const { t } = useLocale()
const homeShell = useHomeShellStore()
const { isLoggedIn } = useLoginSession()
const { isCoarsePointer } = useAdaptiveChrome()
const { onCaptionDoubleClick, captionHostDir } = useAppWindowControls()
const uiDir = useUiTextDirection()
const { dragAttrs, noDragAttrs } = useWindowDrag()
const userCenterRef = ref<UserCenterHandle | null>(null)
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
  refreshWhen: () => homeShell.isRailVisible,
})

const displayName = computed(() => {
  const user = currentUser.value
  return user?.nickName?.trim() || user?.email?.trim() || t('userCenter.account', 'Signed in')
})

const avatarLetter = computed(() => {
  const name = displayName.value.trim()
  return name ? name.slice(0, 1).toUpperCase() : '?'
})

const officialUsageLabel = computed(() => {
  const user = currentUser.value
  if (!isLoggedIn.value || !user) {
    return ''
  }
  const used = user.currentFileLength
  const total = user.maxFileLength
  if (!Number.isFinite(used) || !Number.isFinite(total) || total <= 0) {
    return ''
  }
  return `${formatFileSize(used)} / ${formatFileSize(total)}`
})

const isOfficialStorageFull = computed(() => {
  const user = currentUser.value
  if (!user) {
    return false
  }
  return user.currentFileLength > user.maxFileLength
})

const isCloudSyncEnabled = computed(
  () =>
    currentUser.value?.enableCloudDataSync === true &&
    isPaidPlanTier(resolveUserPlanTier(currentUser.value)),
)
const { health, iconClass } = useCloudSyncHealth()

const syncButtonTitle = computed(() => {
  if (!isLoggedIn.value || !isCloudSyncEnabled.value) {
    return t('userCenter.sync', 'Data sync')
  }
  return t('userCenter.officialStorage', 'Official storage')
})

const syncButtonDetail = computed(() => {
  if (!isLoggedIn.value || !isCloudSyncEnabled.value) {
    return ''
  }
  if (health.value === 'error') {
    return t('userCenter.syncFailedShort', 'Sync failed')
  }
  return officialUsageLabel.value
})

const menuItemClass = (isSelected: boolean) =>
  `flex w-full items-center gap-3 px-3 py-3 text-start text-sm ${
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
  if (homeShell.isWide || !homeShell.userSection) {
    return t('app.title', 'Keepcape')
  }
  return sectionTitle(homeShell.userSection)
})

const detailTitle = computed(() =>
  homeShell.userSection ? sectionTitle(homeShell.userSection) : '',
)

const showLogo = computed(() => homeShell.isWide || !homeShell.userSection)
const showMenu = computed(() => homeShell.isWide || !homeShell.userSection)
const showNestedBack = computed(() => isNestedUserSection(homeShell.userSection))

const isSectionSelected = (section: UserCenterSection) => {
  if (!homeShell.isWide) {
    return false
  }
  if (section === 'account') {
    return isAccountMenuSection(homeShell.userSection)
  }
  return homeShell.userSection === section
}

const onToggleSection = (section: UserCenterSection) => {
  if (homeShell.isWide && homeShell.userSection === section) {
    homeShell.closeUserSection()
    return
  }
  homeShell.openUserSection(section)
}

const onNav = (item: RailNavItem) => {
  if (item.requiresLogin && !checkIsLoggedIn()) {
    homeShell.openLogin()
    return
  }
  onToggleSection(item.id)
}

const onHeaderBack = () => {
  if (!homeShell.userSection) {
    homeShell.closeRailOverlay()
    return
  }
  if (userCenterRef.value) {
    userCenterRef.value.retreat()
    return
  }
  homeShell.closeUserSection()
}

const canRateApp = computed(() => canRequestAppReview())

const showPlatformDownloads = computed(() => {
  if (!hasHostContext()) {
    return false
  }
  const device = getHostContext().device
  if (device.getHostType() === 'web') {
    return true
  }
  if (device.getDeviceType() !== 'desktop') {
    return false
  }
  const os = device.getOS(true)?.toLowerCase() ?? ''
  return os !== 'macos' && os !== 'mac' && os !== 'osx'
})

const onOpenDialog = (dialog: AppMoreDialog) => {
  homeShell.openMoreDialog(dialog)
}

const backLabel = computed(() =>
  homeShell.userSection ? t('userCenter.back', 'Back') : t('tabs.hideSidebar', 'Hide sidebar'),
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
          ? 'w-1/3 max-w-[270px]  shrink-0 border-e bg-muted/60 dark:bg-background'
          : [
              'min-h-0 flex-1',
              homeShell.userSection ? 'bg-background' : 'bg-muted/60 dark:bg-background',
              'pt-safe-t pb-safe-b ps-safe-l pe-safe-r',
            ]
      "
    >
      <header
        class="flex h-11 shrink-0 items-center border-b" v-bind="dragAttrs"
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
            :data-id="homeShell.userSection ? 'user-center-back' : 'menu-close'"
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
          <span class="truncate">{{ menuTitle }}</span>
        </h2>
        <div
          v-if="!homeShell.isWide"
          class="min-w-0"
          aria-hidden="true"
        />
        </div>
      </header>
      <template v-if="showMenu">
        <div
          class="min-h-0 mb-2 flex-auto overflow-y-auto"
          :class="THIN_SCROLLBAR_CLASS"
        >
          <nav class="flex flex-col gap-4 px-3 py-6">
            <SettingGroup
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
                <span class="min-w-0 flex-1 truncate">{{ t('app.clearCache', 'Clear cache') }}</span>
                <LoaderCircle
                  v-if="isCacheSizeLoading && !cacheSizeLabel"
                  class="size-3.5 shrink-0 animate-spin text-muted-foreground"
                  data-id="app-clear-cache-size-loading"
                />
                <span
                  v-else-if="cacheSizeLabel"
                  class="shrink-0 text-xs text-muted-foreground"
                  dir="ltr"
                  data-id="app-clear-cache-size"
                >{{ cacheSizeLabel }}</span>
              </button>
            </SettingGroup>
            <SettingGroup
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
                <span class="min-w-0 flex-1 truncate">{{ item.label }}</span>
                <ChevronRight class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
              </button>
              
              <button
                :class="menuItemClass(false)"
                type="button"
                data-id="app-about"
                @click="onOpenDialog('about')"
              >
                <Info class="size-4 shrink-0 text-muted-foreground" />
                <span class="min-w-0 flex-1 truncate">{{ t('app.about', 'About') }}</span>
              </button>
             
              <button
                v-if="canRateApp"
                :class="menuItemClass(false)"
                type="button"
                data-id="app-review"
                @click="onOpenDialog('appReview')"
              >
                <Star class="size-4 shrink-0 text-muted-foreground" />
                <span class="min-w-0 flex-1 truncate">{{ t('app.rateApp', 'Rate the app') }}</span>
              </button>
            </SettingGroup>
            <SettingGroup :title="t('userCenter.sync', 'Data sync')">
              <button
                :class="menuItemClass(isSectionSelected('syncSettings'))"
                type="button"
                data-id="user-rail-sync"
                @click="onToggleSection('syncSettings')"
              >
                <Cloud
                  class="size-4 shrink-0"
                  :class="iconClass"
                  data-id="user-rail-sync-health"
                  :data-health="health"
                />
                <span class="min-w-0 flex-1 truncate text-start">{{ syncButtonTitle }}</span>
                <span
                  v-if="syncButtonDetail"
                  class="max-w-[46%] shrink-0 truncate text-xs"
                  :class="isOfficialStorageFull ? 'text-destructive' : 'text-muted-foreground'"
                  dir="ltr"
                  data-id="user-rail-sync-detail"
                >{{ syncButtonDetail }}</span>
                <ChevronRight class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
              </button>
            </SettingGroup>
            <WebDownloadList
              v-if="showPlatformDownloads && !homeShell.isWide"
            />
          </nav>
        </div>
        <div class="shrink-0 px-3 pb-3">
          <SettingGroup data-id="user-rail-account">
            <button
              v-if="!isLoggedIn"
              :class="menuItemClass(isSectionSelected('account'))"
              type="button"
              data-id="user-rail-login"
              @click="onToggleSection('account')"
            >
              <CircleUserRound class="size-4 shrink-0 text-muted-foreground" />
              <span class="min-w-0 flex-1 truncate">{{ t('userCenter.home', 'My account') }}</span>
              <ChevronRight class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100" />
            </button>
            <button
              v-else
              :class="menuItemClass(isSectionSelected('account'))"
              type="button"
              data-id="user-rail-account-settings"
              :title="t('userCenter.accountSettings', 'Account settings')"
              @click="onToggleSection('account')"
            >
              <span
                class="flex min-w-0 flex-1 items-center gap-3"
                data-id="user-rail-profile"
              >
                <img
                  v-if="currentUser?.userFace"
                  class="size-6 shrink-0 rounded-full object-cover"
                  :src="currentUser.userFace"
                  alt=""
                >
                <span
                  v-else
                  class="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-medium text-primary"
                >
                  {{ avatarLetter }}
                </span>
                <span class="min-w-0 truncate">{{ displayName }}</span>
              </span>
              <ChevronRight
                class="size-4 shrink-0 text-muted-foreground rtl:-scale-x-100"
                data-id="user-rail-account-arrow"
              />
            </button>
          </SettingGroup>
        </div>
      </template>
      <div
        v-show="!homeShell.isWide && homeShell.userSection"
        class="min-h-0 flex-auto"
      >
        <Teleport
          :to="wideDetailHost ?? 'body'"
          :disabled="!homeShell.isWide || !wideDetailHost"
        >
          <UserCenterPage
            v-if="homeShell.userSection"
            ref="userCenterRef"
            embedded
            class="h-full"
          />
        </Teleport>
      </div>
    </div>
    <section
      v-if="homeShell.isWide"
      class="flex min-h-0 min-w-0 flex-1 flex-col bg-background"
      data-id="menu-panel-detail"
    >
      <header
        class="flex h-11 shrink-0 items-center gap-2 border-b ps-4 pe-2" v-bind="dragAttrs"
        data-id="menu-detail-header"
        @dblclick="onCaptionDoubleClick"
      >
        <Button
          v-if="showNestedBack"
          type="button"
          size="icon-sm"
          variant="ghost"
          v-bind="noDragAttrs"
          data-id="user-center-back"
          :title="t('userCenter.back', 'Back')"
          @click="onHeaderBack"
        >
          <ArrowLeft class="size-4 rtl:-scale-x-100" />
          <span class="sr-only">{{ t('userCenter.back', 'Back') }}</span>
        </Button>
        <h2
          v-if="homeShell.userSection"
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
      <div
        v-if="!homeShell.userSection"
        class="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-8 text-center"
        data-id="menu-panel-brand"
      >
        <div class="flex items-center gap-1">
          <img
            :src="logoSrc"
            alt=""
            class="size-5 shrink-0"
            aria-hidden="true"
          >
          <span class="text-lg font-medium">{{ t('app.title', 'Keepcape') }}</span>
        </div>
        <p class="max-w-xs text-sm leading-relaxed text-muted-foreground">
          {{ t('app.slogan', 'Make clear what you don\'t understand.') }}
        </p>
        <WebDownloadList
          v-if="showPlatformDownloads"
        />
      </div>
      <div
        v-else
        ref="wideDetailHost"
        class="flex min-h-0 flex-1 flex-col"
      />
    </section>
  </aside>
</template>
