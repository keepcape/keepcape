import type { IUrlOpener } from './IUrlOpener'

export class DefaultUrlOpener implements IUrlOpener {
  get isBrowser() {
    return true
  }

  openUrl = async (url: string) => {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}
