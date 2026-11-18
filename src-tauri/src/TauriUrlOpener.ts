import type { IUrlOpener } from '@/urlHandlers/IUrlOpener'
import { openUrl } from '@tauri-apps/plugin-opener'

export class TauriUrlOpener implements IUrlOpener {
  get isBrowser() {
    return false
  }

  openUrl = async (url: string) => {
    await openUrl(url)
  }
}
