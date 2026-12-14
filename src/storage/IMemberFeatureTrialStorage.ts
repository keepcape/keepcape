export type MemberFeatureTrialRow = {
  featureName: string
  startedAt: number
  lastUsedAt: number
}

export interface IMemberFeatureTrialStorage {
  get: (featureName: string) => Promise<MemberFeatureTrialRow | undefined>
  put: (row: MemberFeatureTrialRow) => Promise<void>
  list: () => Promise<MemberFeatureTrialRow[]>
}
