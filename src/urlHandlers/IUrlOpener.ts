export interface IUrlOpener {
  get isBrowser(): boolean
  openUrl(url: string): Promise<void>
}
