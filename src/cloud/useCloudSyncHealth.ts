import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { IEventEmitter } from '@foxycape/core/kernal'
import { currentUser } from '@/user'
import { CloudSyncEvents } from './CloudSyncEvents'
import {
  cloudSyncHealthIconClass,
  cloudSyncHealthSurfaceClass,
  resolveCloudSyncHealth,
  type CloudSyncHealth,
} from './cloudSyncHealth'

const TICK_MS = 30_000

export type CloudSyncHealthPorts = {
  cloudSynchronizer?: {
    state: string
    allowsSyncPlan: (user: unknown) => boolean
  }
  cloudSyncSettings?: { lastCloudSynchronizationDate?: Date | string | number }
  settings?: { firstUsedAt?: number }
  events?: Pick<IEventEmitter, 'on' | 'off'>
}

/**
 * Live health for the account sync icon and the sync settings header.
 * In-flight sync is ignored so the icon and copy do not flicker every poll.
 */
export const useCloudSyncHealth = (ports?: CloudSyncHealthPorts) => {
  const now = ref(Date.now())
  const hasError = ref(false)
  const lastSyncAt = ref<Date | string | number | undefined>()
  const firstUsedAt = ref<number | undefined>()
  let tick: ReturnType<typeof setInterval> | undefined

  const enabled = computed(
    () =>
      currentUser.value?.enableCloudDataSync === true &&
      ports?.cloudSynchronizer?.allowsSyncPlan(currentUser.value) === true,
  )

  const refresh = () => {
    now.value = Date.now()
    if (!ports?.cloudSynchronizer || !ports.cloudSyncSettings || !ports.settings) {
      return
    }
    hasError.value = ports.cloudSynchronizer.state === 'exception'
    lastSyncAt.value = ports.cloudSyncSettings.lastCloudSynchronizationDate
    firstUsedAt.value = ports.settings.firstUsedAt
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
    ports?.events?.on(CloudSyncEvents.FinishCloudDataSynchronize, onFinish)
  })

  onBeforeUnmount(() => {
    if (tick) {
      clearInterval(tick)
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onDocumentVisibilityChange)
    }
    ports?.events?.off(CloudSyncEvents.FinishCloudDataSynchronize, onFinish)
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
