import { VueActivator } from '@/VueActivator'
import { configureWindowDrag } from '@/window/windowDrag'
import '@/style.css'
import '../../desktop/window-chrome.css'
import { bindDesktopOpen } from './bindDesktopOpen'
import { TauriAppHost } from './TauriAppHost'

configureWindowDrag({
  dragAttrs: {
    class: 'window-drag',
    'data-tauri-drag-region': '',
  },
  noDragAttrs: {
    class: 'window-no-drag',
    'data-tauri-drag-region': 'false',
  },
})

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
  .then(async () => {
    VueActivator.initializeVue('#app')
    await bindDesktopOpen()
  })
  .catch(showBootError)
