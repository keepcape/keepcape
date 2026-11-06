export const CLOUD_SYNC_STALE_MS = 10 * 60 * 1000
export const CLOUD_SYNC_OFF_WARN_MS = 7 * 24 * 60 * 60 * 1000

export type CloudSyncHealth = 'off' | 'localRisk' | 'ok' | 'stale' | 'error'

export const toSyncTime = (value?: Date | string | number) => {
  if (value == null) {
    return undefined
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) && value > 0 ? value : undefined
  }
  const date = value instanceof Date ? value : new Date(value)
  const time = date.getTime()
  return Number.isNaN(time) ? undefined : time
}

export const resolveCloudSyncHealth = (input: {
  enabled: boolean
  hasError: boolean
  lastSyncAt?: Date | string | number
  firstUsedAt?: Date | string | number
  now?: number
}): CloudSyncHealth => {
  const now = input.now ?? Date.now()
  if (!input.enabled) {
    const firstUsedAt = toSyncTime(input.firstUsedAt)
    if (firstUsedAt != null && now - firstUsedAt >= CLOUD_SYNC_OFF_WARN_MS) {
      return 'localRisk'
    }
    return 'off'
  }
  if (input.hasError) {
    return 'error'
  }
  const syncedAt = toSyncTime(input.lastSyncAt)
  if (syncedAt != null && now - syncedAt < CLOUD_SYNC_STALE_MS) {
    return 'ok'
  }
  return 'stale'
}

export const cloudSyncHealthIconClass = (health: CloudSyncHealth) => {
  if (health === 'ok') {
    return 'text-emerald-500'
  }
  if (health === 'stale' || health === 'localRisk') {
    return 'text-amber-500'
  }
  if (health === 'error') {
    return 'text-destructive'
  }
  return 'text-muted-foreground'
}

export const cloudSyncHealthSurfaceClass = (health: CloudSyncHealth) => {
  if (health === 'ok') {
    return 'bg-emerald-500/10'
  }
  if (health === 'stale' || health === 'localRisk') {
    return 'bg-amber-500/10'
  }
  if (health === 'error') {
    return 'bg-destructive/10'
  }
  return 'bg-muted'
}
