import '@/style.css'
import { NativeAppHost } from './NativeAppHost'

const showBootError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error('Failed to start Keepcape native app', error)
  const status = document.querySelector('.app-boot-status')
  if (!(status instanceof HTMLElement)) {
    return
  }
  status.textContent = message
  status.classList.add('is-error')
}

new NativeAppHost()
  .start()
  .then(async () => {
    const { VueActivator } = await import('@/VueActivator')
    VueActivator.initializeVue('#app')
  })
  .catch(showBootError)
