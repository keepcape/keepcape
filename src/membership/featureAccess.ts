import { ReaderHub } from '@foxycape/core/ReaderHub'
import { getHostContext, hasHostContext } from '@/hostContext'
import { useHomeShellStore } from '@/stores/useHomeShellStore'
import type { MemberFeatureTrialRow } from '@/storage/IMemberFeatureTrialStorage'
import { currentUser, isLoggedIn, isVip } from '@/user'
import {
  MEMBER_TRIAL_MS,
  MEMBER_TRIAL_PROMPT_KEY,
  type MemberFeatureName,
} from './featureNames'
import { requestMemberTrialPrompt } from './trialPrompt'

export class MemberFeatureDenied extends Error {
  readonly code = 'member-feature-denied'

  constructor() {
    super('member-feature-denied')
    this.name = 'MemberFeatureDenied'
  }
}

export const isMemberFeatureDenied = (error: unknown): boolean =>
  error instanceof MemberFeatureDenied ||
  (typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 'member-feature-denied')

type PermissionState = {
  allow: boolean
  isOnTrial: boolean
  confirmed: boolean
}

const trialStore = () => {
  if (!hasHostContext()) {
    return undefined
  }
  return getHostContext().storage.memberFeatureTrial
}

const isWithinTrial = (startedAt: number, now: number) => now - startedAt <= MEMBER_TRIAL_MS

/**
 * Member gate for a user click. Returns true when the action may start.
 * An already-started session must not call this again.
 */
export const handleMemberFeature = async (featureName: MemberFeatureName): Promise<boolean> => {
  if (!isLoggedIn()) {
    useHomeShellStore().openLogin()
    return false
  }

  const permission = await resolvePermission(featureName)
  if (permission.allow && !permission.isOnTrial) {
    reportTryFeature(featureName, permission, new Date())
    return true
  }

  const store = trialStore()
  if (!store) {
    return false
  }

  const now = Date.now()
  const row = await store.get(featureName)
  if (row?.startedAt) {
    if (!isWithinTrial(row.startedAt, now)) {
      useHomeShellStore().openPlans()
      return false
    }
    await store.put({ ...row, lastUsedAt: now })
    reportTryFeature(featureName, { allow: true, isOnTrial: true, confirmed: true }, new Date(row.startedAt))
    return true
  }

  const prompt = await store.get(MEMBER_TRIAL_PROMPT_KEY)
  if (!prompt) {
    await requestMemberTrialPrompt()
    await store.put({
      featureName: MEMBER_TRIAL_PROMPT_KEY,
      startedAt: now,
      lastUsedAt: now,
    })
  }

  const startedAt = Date.now()
  await store.put({
    featureName,
    startedAt,
    lastUsedAt: startedAt,
  })
  reportTryFeature(featureName, { allow: true, isOnTrial: true, confirmed: true }, new Date(startedAt))
  return true
}

const resolvePermission = async (featureName: MemberFeatureName): Promise<PermissionState> => {
  if (featureName === 'ai' && (currentUser.value?.availableAITokenCount ?? 0) > 0) {
    return { allow: true, isOnTrial: false, confirmed: true }
  }
  if (isVip()) {
    return { allow: true, isOnTrial: false, confirmed: true }
  }
  return { allow: false, isOnTrial: true, confirmed: false }
}

const reportTryFeature = (
  featureName: MemberFeatureName,
  permission: PermissionState,
  tryDate: Date,
) => {
  void sendTryFeature(featureName, permission, tryDate)
}

const sendTryFeature = async (
  featureName: MemberFeatureName,
  permission: PermissionState,
  tryDate: Date,
) => {
  if (!hasHostContext()) {
    return
  }
  try {
    const { apiClient, storage, owner } = getHostContext()
    const rows = await storage.memberFeatureTrial.list()
    const features = rows.filter((row) => row.featureName !== MEMBER_TRIAL_PROMPT_KEY)
    const prompt = rows.find((row) => row.featureName === MEMBER_TRIAL_PROMPT_KEY)
    const data: Record<string, unknown> = {
      title: featureName,
      featureName,
      tryFeatureDate: tryDate.toISOString(),
      permissionState: JSON.stringify(permission),
      clientTryFeatures: JSON.stringify(features.map(toReportedFeature)),
    }
    if (prompt?.startedAt) {
      data.clientConfirmedTryFeatureDate = new Date(prompt.startedAt).toISOString()
    }
    const reader = ReaderHub.getActiveReader() as
      | {
          context?: {
            getTitle?: () => string
            metadata?: { title?: string; fileName?: string; extension?: string }
          }
        }
      | undefined
    const metadata = reader?.context?.metadata
    const objectTitle = reader?.context?.getTitle?.()?.trim() || metadata?.title || metadata?.fileName
    if (objectTitle) {
      data.objectTitle = objectTitle
    }
    if (metadata?.extension) {
      data.objectExtension = metadata.extension
    }
    try {
      const resources = await storage.resource.list(await owner.getOwnerId())
      data.resourceCount = resources.length
    } catch {
      /* shelf size is optional on the report */
    }
    await apiClient.post('/reader/device/tryfeature', { dataJson: JSON.stringify(data) }, true)
  } catch {
    /* usage report must not block the feature */
  }
}

const toReportedFeature = (row: MemberFeatureTrialRow) => ({
  featureName: row.featureName,
  tryDate: new Date(row.startedAt).toISOString(),
  lastUsedAt: new Date(row.lastUsedAt).toISOString(),
})
