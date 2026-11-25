import type { IUrlOpener } from '@/urlHandlers/IUrlOpener'
import { callHarmony, isHarmonyShell } from './HarmonyBridge'

/** Opens http(s) pages in the in-app browser, and mailto addresses in the system mail app. */
export class HarmonyUrlOpener implements IUrlOpener {
  get isBrowser() {
    return true
  }

  openUrl = async (url: string) => {
    const target = url.trim()
    if (!target) {
      return
    }
    if (!isHarmonyShell()) {
      const { DefaultUrlOpener } = await import('@/urlHandlers/DefaultUrlOpener')
      await new DefaultUrlOpener().openUrl(target)
      return
    }
    if (/^mailto:/i.test(target)) {
      await callHarmony('openMail', { url: target })
      return
    }
    await callHarmony('openOauth', { url: target })
  }
}
