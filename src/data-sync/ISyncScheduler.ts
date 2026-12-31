/** Decides when a channel runs. Official may use SSE; drive and WebDAV poll. */
export type ISyncScheduler = {
  start: () => void
  stop: () => void
  runNow: () => Promise<void>
  onAppForeground: () => void
}
