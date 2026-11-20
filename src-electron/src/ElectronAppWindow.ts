import { ApiBridgeKeys } from './ApiBridgeKeys'
import { appWindowChannels } from '@/window/appWindowChannels'
import type { AppWindowBoundsListener, CaptionSide, IAppWindow } from '@/window/IAppWindow'

export class ElectronAppWindow implements IAppWindow {
  private readonly localApi = window.localApi
  private readonly listeners = new Set<AppWindowBoundsListener>()
  private isListening = false

  minimize = () => this.localApi.invoke(appWindowChannels.minimize)

  maximize = () => this.localApi.invoke(appWindowChannels.maximize)

  restore = () => this.localApi.invoke(appWindowChannels.restore)

  toggleMaximized = () => this.localApi.invoke(appWindowChannels.toggleMaximized)

  close = () => this.localApi.invoke(appWindowChannels.close)

  queryMaximized = () => this.localApi.invoke(appWindowChannels.queryMaximized) as Promise<boolean>

  queryFullscreen = () => this.localApi.invoke(ApiBridgeKeys.IsFullscreenKey) as Promise<boolean>

  queryCaptionSide = () =>
    this.localApi.invoke(appWindowChannels.queryCaptionSide) as Promise<CaptionSide>

  enterFullscreen = () => this.localApi.invoke(ApiBridgeKeys.EnterFullscreenKey) as Promise<void>

  exitFullscreen = () => this.localApi.invoke(ApiBridgeKeys.ExitFullscreenKey) as Promise<void>

  subscribeBoundsChange = (listener: AppWindowBoundsListener) => {
    this.listeners.add(listener)
    this.ensureIpcBridge()
    return () => {
      this.listeners.delete(listener)
    }
  }

  private ensureIpcBridge = () => {
    if (this.isListening) {
      return
    }
    this.isListening = true
    this.localApi.on(appWindowChannels.boundsChanged, () => {
      for (const listener of this.listeners) {
        listener()
      }
    })
  }
}
