import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { setAccessGateOccupied } from '@/user/UserEventNames'
import { useWorkspaceStore } from './useWorkspaceStore'
import type { AppMoreDialog, PlansAnchor, UserCenterSection } from '@/app-shell/types'
import { clampUserRailWidth, USER_RAIL_WIDTH } from '@/app-shell/userRail'
import { migratePrefKey } from '@/lib/prefKeys'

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
  const isRailOverlayOpen = ref(false)
  const userSection = ref<UserCenterSection | null>(null)
  const isLoginOpen = ref(false)
  const pendingUserSection = ref<UserCenterSection | null>(null)
  const plansAnchor = ref<PlansAnchor | null>(null)
  const isDeleteAccountOpen = ref(false)
  const moreDialog = ref<AppMoreDialog | null>(null)
  const isChangelogOpen = ref(false)

  const isRailVisible = computed(() => isRailOverlayOpen.value)
  const isRailOverlay = computed(() => isRailOverlayOpen.value)

  const openRailOverlay = () => {
    userSection.value = isWide.value ? 'about' : null
    isRailOverlayOpen.value = true
  }

  const closeRailOverlay = () => {
    userSection.value = null
    isRailOverlayOpen.value = false
  }

  const toggleRail = () => {
    if (isRailOverlayOpen.value) {
      closeRailOverlay()
      return
    }
    openRailOverlay()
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
    userSection.value = section
    isRailOverlayOpen.value = true
  }

  const openPlans = (anchor?: PlansAnchor) => {
    plansAnchor.value = anchor ?? null
    userSection.value = 'plans'
    isRailOverlayOpen.value = true
  }

  const consumePlansAnchor = () => {
    const next = plansAnchor.value
    plansAnchor.value = null
    return next
  }

  const closeUserSection = () => {
    userSection.value = isWide.value && isRailOverlayOpen.value ? 'about' : null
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
    isRailOverlayOpen,
    isRailVisible,
    isRailOverlay,
    userSection,
    isLoginOpen,
    isDeleteAccountOpen,
    moreDialog,
    isChangelogOpen,
    toggleRail,
    openRailOverlay,
    closeRailOverlay,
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
