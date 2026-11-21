import { migratePrefKey } from '@/lib/prefKeys'

export const UPGRADE_CONFIRMED_VERSION_KEY = migratePrefKey(
  'foxycape.upgrade.confirmedVersion',
  'keepcape.upgrade.confirmedVersion',
)

export const readConfirmedVersion = () => {
  try {
    return localStorage.getItem(UPGRADE_CONFIRMED_VERSION_KEY)?.trim() ?? ''
  } catch {
    return ''
  }
}

export const writeConfirmedVersion = (version: string) => {
  const next = version.trim()
  if (!next) {
    return
  }
  try {
    localStorage.setItem(UPGRADE_CONFIRMED_VERSION_KEY, next)
  } catch {
    // ignore quota / private-mode failures
  }
}

const OFFERED_UPGRADE_VERSION_KEY = 'keepcape.upgrade.offeredVersion'

export const readOfferedUpgradeVersion = () => {
  try {
    return localStorage.getItem(OFFERED_UPGRADE_VERSION_KEY)?.trim() ?? ''
  } catch {
    return ''
  }
}

export const writeOfferedUpgradeVersion = (version: string) => {
  const next = version.trim()
  if (!next) {
    return
  }
  try {
    localStorage.setItem(OFFERED_UPGRADE_VERSION_KEY, next)
  } catch {
    // ignore quota / private-mode failures
  }
}
