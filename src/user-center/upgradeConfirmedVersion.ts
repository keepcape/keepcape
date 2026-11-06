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
