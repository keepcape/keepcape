import { VueActivator } from '@/VueActivator'
import '@/style.css'
import { TauriAppHost } from './TauriAppHost'

const showBootError = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error('Failed to start Keepcape', error)
  const status = document.querySelector('.app-boot-status')
  if (!(status instanceof HTMLElement)) {
    return
  }
  status.textContent = message
  status.classList.add('is-error')
}

new TauriAppHost()
  .start()
  .then(() => {
    VueActivator.initializeVue('#app')
  })
  .catch(showBootError)
