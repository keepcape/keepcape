import { VueActivator } from '@/VueActivator'
import { useBookshelfStore } from '@/bookshelf/useBookshelfStore'
import '@/style.css'
import { ElectronAppHost } from './ElectronAppHost'
import { bindOpenExternalFileHandler } from './openExternalFile'

new ElectronAppHost().start().then(() => {
  VueActivator.initializeVue('#app')
  const bookshelf = useBookshelfStore()
  bindOpenExternalFileHandler((request) => {
    void bookshelf.openExternalFile(request.fileHandle, { offerShelf: true })
  })
})
