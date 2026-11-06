import type { IUrlOpener } from '@/urlHandlers/IUrlOpener'
import { ApiBridgeKeys } from './ApiBridgeKeys'

export class CustomUrlOpener implements IUrlOpener {
  get isBrowser() {
    return false
  }

  openUrl = async (url: string) => {
    await window.localApi.invoke(ApiBridgeKeys.OpenExternalKey, url)
  }
}
