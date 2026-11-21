import type { AppWindowBoundsListener, CaptionSide, IAppWindow } from '@/window/IAppWindow'
import { callHarmony, onHarmonyEvent } from './HarmonyBridge'

export class HarmonyAppWindow implements IAppWindow {
  private readonly listeners = new Set<AppWindowBoundsListener>()
  private unsubscribe?: () => void

  minimize = () => callHarmony<void>('windowMinimize')

  maximize = () => callHarmony<void>('windowMaximize')

  restore = () => callHarmony<void>('windowRestore')

  toggleMaximized = () => callHarmony<void>('windowToggleMaximized')

  close = () => callHarmony<void>('windowClose')

  queryMaximized = () => callHarmony<boolean>('windowQueryMaximized')

  queryFullscreen = () => callHarmony<boolean>('windowQueryFullscreen')

  queryCaptionSide = () => callHarmony<CaptionSide>('windowQueryCaptionSide')

  enterFullscreen = () => callHarmony<void>('windowEnterFullscreen')

  exitFullscreen = () => callHarmony<void>('windowExitFullscreen')

  subscribeBoundsChange = (listener: AppWindowBoundsListener) => {
    this.listeners.add(listener)
    if (!this.unsubscribe) {
      this.unsubscribe = onHarmonyEvent((event) => {
        if (event !== 'bounds') {
          return
        }
        for (const current of this.listeners) {
          current()
        }
      })
    }
    return () => {
      this.listeners.delete(listener)
    }
  }
}
