import { onBeforeUnmount, ref } from 'vue'
import {
  getDownloadedUpdateVersion,
  getIsUpdateReady,
  subscribeAppUpdatePrompt,
} from '@/app-shell/appUpdatePrompt'

export const useAppUpdatePrompt = () => {
  const isUpdateReady = ref(getIsUpdateReady())
  const downloadedUpdateVersion = ref(getDownloadedUpdateVersion())

  const unsubscribe = subscribeAppUpdatePrompt(() => {
    isUpdateReady.value = getIsUpdateReady()
    downloadedUpdateVersion.value = getDownloadedUpdateVersion()
  })

  onBeforeUnmount(() => {
    unsubscribe()
  })

  return {
    isUpdateReady,
    downloadedUpdateVersion,
  }
}
