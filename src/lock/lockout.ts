export const LOCKOUT_BASE_MS = 30_000
export const LOCKOUT_CAP_MS = 3 * 60 * 60 * 1000
export const LOCKOUT_FREE_ATTEMPTS = 5

export type LockoutRecord = {
  failedCount: number
  waitUntil: number
  lastSeen: number
}

export type LockoutView = {
  failedCount: number
  remainingMs: number
  waitUntil: number
}

export const emptyLockout = (now: number): LockoutRecord => ({
  failedCount: 0,
  waitUntil: 0,
  lastSeen: now,
})

export const lockoutDelayMs = (failedCount: number) => {
  if (!Number.isFinite(failedCount) || failedCount < 6) {
    return 0
  }
  const exponent = Math.floor(failedCount) - 6
  if (exponent >= 20) {
    return LOCKOUT_CAP_MS
  }
  return Math.min(LOCKOUT_BASE_MS * 2 ** exponent, LOCKOUT_CAP_MS)
}

export const toLockoutView = (record: LockoutRecord, now: number): LockoutView => ({
  failedCount: record.failedCount,
  remainingMs: Math.max(0, record.waitUntil - now),
  waitUntil: record.waitUntil,
})

export const observeLockout = (record: LockoutRecord, now: number) => {
  if (now < record.lastSeen) {
    const remainingMs = Math.max(0, record.waitUntil - record.lastSeen)
    const shifted: LockoutRecord = {
      ...record,
      waitUntil: now + remainingMs,
      lastSeen: now,
    }
    return { record: shifted, view: toLockoutView(shifted, now) }
  }
  const next: LockoutRecord = { ...record, lastSeen: now }
  return { record: next, view: toLockoutView(next, now) }
}

export const nextLockoutFailure = (record: LockoutRecord, now: number) => {
  const observed = observeLockout(record, now)
  if (observed.view.remainingMs > 0) {
    return observed
  }
  const failedCount = observed.record.failedCount + 1
  const delay = lockoutDelayMs(failedCount)
  const next: LockoutRecord = {
    failedCount,
    waitUntil: now + delay,
    lastSeen: now,
  }
  return { record: next, view: toLockoutView(next, now) }
}

export const formatLockoutDuration = (remainingMs: number) => {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const pad = (value: number) => String(value).padStart(2, '0')
  if (hours > 0) {
    return `${hours}:${pad(minutes)}:${pad(seconds)}`
  }
  return `${minutes}:${pad(seconds)}`
}
