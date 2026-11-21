import '@/style.css'
import './HarmonyBridge'
import { HarmonyAppHost } from './HarmonyAppHost'

const showBootError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error('Failed to start Keepcape Harmony app', error)
  const status = document.querySelector('.app-boot-status')
  if (!(status instanceof HTMLElement)) {
    return
  }
  status.textContent = message
  status.classList.add('is-error')
}

new HarmonyAppHost()
  .start()
  .then(async () => {
    const { VueActivator } = await import('@/VueActivator')
    VueActivator.initializeVue('#app')
  })
  .catch(showBootError)
