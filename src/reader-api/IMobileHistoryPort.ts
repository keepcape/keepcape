export type HistoryTarget = {
  closed?: boolean
}

export type IMobileHistoryPort = {
  pushHistoryState: (target: HistoryTarget, close: () => void) => void
  historyBack: (target: HistoryTarget) => void
}
