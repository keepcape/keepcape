import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { getHostContext, hasHostContext } from '@/hostContext'
import { currentUser } from '@/user'
import { isPaidPlanTier, resolveUserPlanTier } from '@/user-center/plans/planTypes'
import { CloudSyncEvents } from './CloudSyncEvents'
import {
  cloudSyncHealthIconClass,
  cloudSyncHealthSurfaceClass,
  resolveCloudSyncHealth,
  type CloudSyncHealth,
} from './cloudSyncHealth'

const TICK_MS = 30_000

/**
 * Live health for the account sync icon and the sync settings header.
 * In-flight sync is ignored so the icon and copy do not flicker every poll.
 */
export const useCloudSyncHealth = () => {
  const now = ref(Date.now())
  const hasError = ref(false)
  const lastSyncAt = ref<Date | string | number | undefined>()
  const firstUsedAt = ref<number | undefined>()
  let tick: ReturnType<typeof setInterval> | undefined

  const enabled = computed(
    () =>
      currentUser.value?.enableCloudDataSync === true &&
      isPaidPlanTier(resolveUserPlanTier(currentUser.value)),
  )

  const refresh = () => {
    now.value = Date.now()
    if (!hasHostContext()) {
      return
    }
    const { cloudSynchronizer, cloudSyncSettings, settings } = getHostContext()
    hasError.value = cloudSynchronizer.state === 'exception'
    lastSyncAt.value = cloudSyncSettings.lastCloudSynchronizationDate
    firstUsedAt.value = settings.firstUsedAt
  }

  const health = computed((): CloudSyncHealth =>
    resolveCloudSyncHealth({
      enabled: enabled.value,
      hasError: hasError.value,
      lastSyncAt: lastSyncAt.value,
      firstUsedAt: firstUsedAt.value,
      now: now.value,
    }),
  )

  const iconClass = computed(() => cloudSyncHealthIconClass(health.value))
  const surfaceClass = computed(() => cloudSyncHealthSurfaceClass(health.value))

  const onFinish = () => {
    refresh()
  }

  const onDocumentVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
      return
    }
    refresh()
  }

  onMounted(() => {
    refresh()
    tick = setInterval(() => {
      now.value = Date.now()
    }, TICK_MS)
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', onDocumentVisibilityChange)
    }
    if (!hasHostContext()) {
      return
    }
    const { events } = getHostContext()
    events.on(CloudSyncEvents.FinishCloudDataSynchronize, onFinish)
  })

  onBeforeUnmount(() => {
    if (tick) {
      clearInterval(tick)
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onDocumentVisibilityChange)
    }
    if (!hasHostContext()) {
      return
    }
    const { events } = getHostContext()
    events.off(CloudSyncEvents.FinishCloudDataSynchronize, onFinish)
  })

  return {
    enabled,
    hasError,
    lastSyncAt,
    firstUsedAt,
    health,
    iconClass,
    surfaceClass,
    refresh,
  }
}
