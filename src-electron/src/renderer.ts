import { VueActivator } from '@/VueActivator'
import { useBookshelfStore } from '@/bookshelf/useBookshelfStore'
import { configureWindowDrag } from '@/window/windowDrag'
import '@/style.css'
import '../../desktop/window-chrome.css'
import { ElectronAppHost } from './ElectronAppHost'
import { bindOpenExternalFileHandler } from './openExternalFile'

configureWindowDrag({
  dragAttrs: { class: 'window-drag' },
  noDragAttrs: { class: 'window-no-drag' },
})

new ElectronAppHost().start().then(() => {
  VueActivator.initializeVue('#app')
  const bookshelf = useBookshelfStore()
  bindOpenExternalFileHandler((request) => {
    void bookshelf.openExternalFile(request.fileHandle, { offerShelf: true })
  })
})
