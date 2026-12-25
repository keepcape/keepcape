export {
  KV_LOCAL_DEK,
  KV_LOCK_PROFILES,
  KV_LOCKOUT,
  MIN_ENCRYPTION_PASSWORD_LENGTH,
  MIN_LOCK_TEXT_LENGTH,
  MIN_PATTERN_LENGTH,
  PRIMARY_NOTEBOOK_ID,
  collectProfileVerifiers,
  createLockVerifier,
  createNotebookId,
  hashLockSecret,
  isValidPattern,
  matchesLockSecret,
  matchesVerifier,
  profileHasPattern,
  profileHasSecret,
  profileMatchesSecret,
  serializePattern,
} from './lockProfiles'
export {
  LOCKOUT_BASE_MS,
  LOCKOUT_CAP_MS,
  LOCKOUT_FREE_ATTEMPTS,
  emptyLockout,
  formatLockoutDuration,
  lockoutDelayMs,
  nextLockoutFailure,
  observeLockout,
} from './lockout'
export type { LockKind, LockProfile, LockVerifier } from './lockProfiles'
export type { LockoutRecord, LockoutView } from './lockout'
