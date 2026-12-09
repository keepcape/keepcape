export type IAiQuota = {
  markExhausted: () => Promise<void>
  updateAvailableAITokenCount: () => Promise<void>
}
