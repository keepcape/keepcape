import { platform } from '@tauri-apps/plugin-os'
import { VueActivator } from '@/VueActivator'
import { configureWindowDrag } from '@/window/windowDrag'
import '@/style.css'
import '../../desktop/window-chrome.css'
import { bindDesktopOpen } from './bindDesktopOpen'
import { TauriAppHost } from './TauriAppHost'

// A bare data-tauri-drag-region only drags when the click lands on that
// element itself. Title bars are covered by children, so those clicks never
// move the window. WebKitGTK ignores -webkit-app-region, and WKWebView does
// not extend a parent's drag region over descendant boxes. "deep" drags the
// subtree; clickable and no-drag children still block it. Windows WebView2
// does honor -webkit-app-region on the parent.
const dragRegion = platform() === 'windows' ? '' : 'deep'

configureWindowDrag({
  dragAttrs: {
    class: 'window-drag',
    'data-tauri-drag-region': dragRegion,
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
