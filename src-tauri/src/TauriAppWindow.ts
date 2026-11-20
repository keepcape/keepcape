import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import type { AppWindowBoundsListener, CaptionSide, IAppWindow } from '@/window/IAppWindow'

export class TauriAppWindow implements IAppWindow {
  private readonly window = getCurrentWindow()
  private readonly listeners = new Set<AppWindowBoundsListener>()
  private listening: Promise<void> | undefined

  minimize = () => this.window.minimize()

  maximize = () => this.window.maximize()

  restore = () => this.window.unmaximize()

  toggleMaximized = () => this.window.toggleMaximize()

  close = () => this.window.close()

  queryMaximized = () => this.window.isMaximized()

  queryFullscreen = () => this.window.isFullscreen()

  queryCaptionSide = async (): Promise<CaptionSide> => {
    const side = await invoke<string>('caption_side')
    return side === 'right' ? 'right' : 'left'
  }

  enterFullscreen = () => this.window.setFullscreen(true)

  exitFullscreen = () => this.window.setFullscreen(false)

  subscribeBoundsChange = (listener: AppWindowBoundsListener) => {
    this.listeners.add(listener)
    void this.ensureListening()
    return () => {
      this.listeners.delete(listener)
    }
  }

  private ensureListening = () => {
    if (this.listening) {
      return this.listening
    }
    this.listening = this.window.onResized(() => {
      for (const listener of this.listeners) {
        listener()
      }
    }).then(() => undefined)
    return this.listening
  }
}
