type InstallHandler = () => void | Promise<void>

let isUpdateReady = false
let downloadedUpdateVersion = ''
let installHandler: InstallHandler | undefined
const listeners = new Set<() => void>()

const notify = () => {
  for (const listener of listeners) {
    listener()
  }
}

export const getIsUpdateReady = () => isUpdateReady

export const getDownloadedUpdateVersion = () => downloadedUpdateVersion

export const subscribeAppUpdatePrompt = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export const bindAppUpdateInstaller = (install: InstallHandler) => {
  installHandler = install
}

export const showDownloadedUpdate = (version: string) => {
  downloadedUpdateVersion = version
  isUpdateReady = true
  notify()
}

export const dismissDownloadedUpdate = () => {
  isUpdateReady = false
  downloadedUpdateVersion = ''
  notify()
}

export const confirmDownloadedUpdate = async () => {
  await installHandler?.()
}
