import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { setAccessGateOccupied } from '@/user/UserEventNames'
import { useWorkspaceStore } from './useWorkspaceStore'
import type { AppMoreDialog, PlansAnchor, UserCenterSection } from '@/app-shell/types'
import { clampUserRailWidth, USER_RAIL_WIDTH } from '@/app-shell/userRail'
import { migratePrefKey } from '@/lib/prefKeys'
import {
  isAccountChildSection,
  isAccountMenuSection,
  isSettingsDrillSection,
  isSettingsSection,
} from '@/user-center/userSectionNav'

export type HomeDrawer = 'settings' | 'account'
export type MobileHomeTab = 'shelf' | 'mine' | 'settings'

const USER_RAIL_PINNED_KEY = migratePrefKey('foxycape.home.userRailPinned', 'keepcape.home.userRailPinned')
const USER_RAIL_WIDTH_KEY = migratePrefKey('foxycape.home.userRailWidth', 'keepcape.home.userRailWidth')
const WIDE_RAIL_QUERY = '(min-width: 768px)'

const readPinned = () => {
  try {
    const raw = localStorage.getItem(USER_RAIL_PINNED_KEY)
    return raw !== '0'
  } catch {
    return true
  }
}

const readRailWidth = () => {
  try {
    const raw = localStorage.getItem(USER_RAIL_WIDTH_KEY)
    const value = raw == null ? Number.NaN : Number.parseFloat(raw)
    return clampUserRailWidth(value)
  } catch {
    return USER_RAIL_WIDTH
  }
}

const writeRailWidth = (width: number) => {
  try {
    localStorage.setItem(USER_RAIL_WIDTH_KEY, String(Math.round(width)))
  } catch {
    // ignore quota / private-mode failures
  }
}

const subscribeWideQuery = (onChange: (matches: boolean) => void) => {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    onChange(false)
    return
  }
  const media = window.matchMedia(WIDE_RAIL_QUERY)
  onChange(media.matches)
  const onMediaChange = (event: MediaQueryListEvent) => {
    onChange(event.matches)
  }
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', onMediaChange)
    return
  }
  media.addListener?.(onMediaChange)
}

export const useHomeShellStore = defineStore('home-shell', () => {
  const isWide = ref(false)
  subscribeWideQuery((matches) => {
    isWide.value = matches
  })
  const isRailPinned = ref(readPinned())
  const railWidth = ref(readRailWidth())
  const homeDrawer = ref<HomeDrawer | null>(null)
  const mobileHomeTab = ref<MobileHomeTab>('shelf')
  const accountSection = ref<UserCenterSection | null>('account')
  const settingsSection = ref<UserCenterSection | null>(null)
  const accountRetreat = ref<(() => void) | null>(null)
  const isLoginOpen = ref(false)
  const pendingUserSection = ref<UserCenterSection | null>(null)
  const plansAnchor = ref<PlansAnchor | null>(null)
  const isDeleteAccountOpen = ref(false)
  const moreDialog = ref<AppMoreDialog | null>(null)
  const isChangelogOpen = ref(false)

  const isRailOverlayOpen = computed(() => homeDrawer.value != null)
  const isRailVisible = computed(
    () => homeDrawer.value != null || (!isWide.value && mobileHomeTab.value === 'settings'),
  )
  const isRailOverlay = isRailOverlayOpen
  const isSettingsSurfaceActive = computed(
    () =>
      (isWide.value && homeDrawer.value === 'settings') ||
      (!isWide.value && mobileHomeTab.value === 'settings'),
  )
  const isAccountSurfaceActive = computed(
    () =>
      (isWide.value && homeDrawer.value === 'account') ||
      (!isWide.value && mobileHomeTab.value === 'mine'),
  )
  const userSection = computed<UserCenterSection | null>(() => {
    if (homeDrawer.value === 'account') {
      return accountSection.value
    }
    if (homeDrawer.value === 'settings') {
      return settingsSection.value
    }
    if (!isWide.value && mobileHomeTab.value === 'mine') {
      return accountSection.value
    }
    if (!isWide.value && mobileHomeTab.value === 'settings') {
      return settingsSection.value
    }
    return null
  })
  const isMobileDrilled = computed(
    () =>
      !isWide.value &&
      (mobileHomeTab.value === 'settings' ||
        (mobileHomeTab.value === 'mine' && isAccountChildSection(accountSection.value))),
  )

  const setMobileHomeTab = (next: MobileHomeTab) => {
    if (next === mobileHomeTab.value) {
      return
    }
    if (mobileHomeTab.value === 'settings' && isSettingsDrillSection(settingsSection.value)) {
      settingsSection.value = null
    }
    if (mobileHomeTab.value === 'mine' && isAccountChildSection(accountSection.value)) {
      accountSection.value = 'account'
    }
    mobileHomeTab.value = next
    if (next === 'mine' && !isAccountMenuSection(accountSection.value)) {
      accountSection.value = 'account'
    }
  }

  const openSettingsSurface = (section: UserCenterSection | null) => {
    const nextSettings = isWide.value ? (section ?? 'about') : section
    if (!isWide.value) {
      if (mobileHomeTab.value !== 'settings') {
        setMobileHomeTab('settings')
      } else if (isSettingsDrillSection(settingsSection.value) && nextSettings == null) {
        settingsSection.value = null
      }
      settingsSection.value = nextSettings
      return
    }
    if (isAccountChildSection(accountSection.value)) {
      accountSection.value = 'account'
    }
    homeDrawer.value = 'settings'
    settingsSection.value = nextSettings
  }

  const openAccountSurface = (section: UserCenterSection) => {
    if (!isWide.value) {
      if (mobileHomeTab.value !== 'mine') {
        setMobileHomeTab('mine')
      }
      accountSection.value = section
      return
    }
    if (
      homeDrawer.value === 'settings' &&
      settingsSection.value &&
      settingsSection.value !== 'about'
    ) {
      settingsSection.value = 'about'
    }
    homeDrawer.value = 'account'
    accountSection.value = section
  }

  const openRailOverlay = () => {
    openSettingsSurface(null)
  }

  const closeRailOverlay = () => {
    const kind = homeDrawer.value
    homeDrawer.value = null
    if (kind === 'settings' && isWide.value) {
      settingsSection.value = null
    }
  }

  const closeAccountDrawer = () => {
    if (homeDrawer.value === 'account') {
      homeDrawer.value = null
    }
    if (!isAccountChildSection(accountSection.value)) {
      accountSection.value = 'account'
    }
  }

  const toggleRail = () => {
    if (!isWide.value) {
      if (mobileHomeTab.value === 'settings' && !isSettingsDrillSection(settingsSection.value)) {
        setMobileHomeTab('shelf')
        return
      }
      openSettingsSurface(null)
      return
    }
    if (homeDrawer.value === 'settings') {
      closeRailOverlay()
      return
    }
    openSettingsSurface(null)
  }

  const toggleAccountDrawer = () => {
    if (!isWide.value) {
      setMobileHomeTab(mobileHomeTab.value === 'mine' ? 'shelf' : 'mine')
      return
    }
    if (homeDrawer.value === 'account') {
      closeRailOverlay()
      return
    }
    openAccountSurface('account')
  }

  const closeSettingsSection = () => {
    if (isWide.value && homeDrawer.value === 'settings') {
      settingsSection.value = 'about'
      return
    }
    settingsSection.value = null
  }

  const registerAccountRetreat = (retreat: (() => void) | null) => {
    accountRetreat.value = retreat
  }

  const requestAccountRetreat = () => {
    accountRetreat.value?.()
  }

  const setRailWidth = (width: number, persist = true) => {
    const next = clampUserRailWidth(width)
    if (next === railWidth.value) {
      if (persist) {
        writeRailWidth(next)
      }
      return
    }
    railWidth.value = next
    if (persist) {
      writeRailWidth(next)
    }
  }

  const openUserSection = (section: UserCenterSection) => {
    if (section !== 'plans') {
      plansAnchor.value = null
    }
    if (isSettingsSection(section)) {
      openSettingsSurface(section)
      return
    }
    openAccountSurface(section)
  }

  const openPlans = (anchor?: PlansAnchor) => {
    plansAnchor.value = anchor ?? null
    openAccountSurface('plans')
  }

  const consumePlansAnchor = () => {
    const next = plansAnchor.value
    plansAnchor.value = null
    return next
  }

  const closeUserSection = () => {
    if (isAccountSurfaceActive.value) {
      if (isAccountChildSection(accountSection.value)) {
        accountSection.value = 'account'
        return
      }
      closeAccountDrawer()
      return
    }
    closeSettingsSection()
  }

  const openLogin = (then?: UserCenterSection) => {
    pendingUserSection.value = then ?? null
    useWorkspaceStore().dismissAccessOverlays()
    setAccessGateOccupied(true)
    isLoginOpen.value = true
  }

  const closeLogin = () => {
    isLoginOpen.value = false
  }

  const consumePendingUserSection = () => {
    const next = pendingUserSection.value
    pendingUserSection.value = null
    return next
  }

  const openDeleteAccount = () => {
    isDeleteAccountOpen.value = true
  }

  const closeDeleteAccount = () => {
    isDeleteAccountOpen.value = false
  }

  const openMoreDialog = (dialog: AppMoreDialog) => {
    moreDialog.value = dialog
  }

  const closeMoreDialog = () => {
    moreDialog.value = null
  }

  const openChangelog = () => {
    isChangelogOpen.value = true
  }

  const closeChangelog = () => {
    isChangelogOpen.value = false
  }

  return {
    isWide,
    isRailPinned,
    railWidth,
    homeDrawer,
    mobileHomeTab,
    accountSection,
    settingsSection,
    isAccountSurfaceActive,
    isSettingsSurfaceActive,
    isMobileDrilled,
    isRailOverlayOpen,
    isRailVisible,
    isRailOverlay,
    userSection,
    isLoginOpen,
    isDeleteAccountOpen,
    moreDialog,
    isChangelogOpen,
    setMobileHomeTab,
    toggleRail,
    toggleAccountDrawer,
    openRailOverlay,
    closeRailOverlay,
    closeAccountDrawer,
    closeSettingsSection,
    registerAccountRetreat,
    requestAccountRetreat,
    setRailWidth,
    openUserSection,
    openPlans,
    consumePlansAnchor,
    closeUserSection,
    openLogin,
    closeLogin,
    consumePendingUserSection,
    openDeleteAccount,
    closeDeleteAccount,
    openMoreDialog,
    closeMoreDialog,
    openChangelog,
    closeChangelog,
  }
})
