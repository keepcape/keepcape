import { ref } from 'vue'

export const isUpdateReady = ref(false)
export const downloadedUpdateVersion = ref('')

type InstallHandler = () => void | Promise<void>

let installHandler: InstallHandler | undefined

export const bindAppUpdateInstaller = (install: InstallHandler) => {
  installHandler = install
}

export const showDownloadedUpdate = (version: string) => {
  downloadedUpdateVersion.value = version
  isUpdateReady.value = true
}

export const dismissDownloadedUpdate = () => {
  isUpdateReady.value = false
  downloadedUpdateVersion.value = ''
}

export const confirmDownloadedUpdate = async () => {
  await installHandler?.()
}
