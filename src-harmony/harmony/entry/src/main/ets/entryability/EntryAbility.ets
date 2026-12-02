import { AbilityConstant, UIAbility, Want } from '@kit.AbilityKit'
import { BusinessError, deviceInfo } from '@kit.BasicServicesKit'
import { window } from '@kit.ArkUI'
import { AppWindowHost } from '../host/AppWindowHost'
import { handleWeChatWant } from '../host/HarmonyCheckout'
import { acceptIncomingWant } from '../host/IncomingFile'
import { publishCurrentInsets, watchWindow } from '../bridge/NativeBridge'
import { setTtsAppForeground } from '../tts/HarmonyTextToSpeech'

const PC_MIN_WIDTH = 960
const PC_MIN_HEIGHT = 640
const PC_WIDTH = 1280
const PC_HEIGHT = 800

export default class EntryAbility extends UIAbility {
  private contentReady: boolean = false

  onCreate(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    void launchParam
    AppWindowHost.abilityContext = this.context
    handleWeChatWant(want)
    acceptIncomingWant(want)
  }

  onNewWant(want: Want, launchParam: AbilityConstant.LaunchParam): void {
    void launchParam
    handleWeChatWant(want)
    acceptIncomingWant(want)
  }

  onWindowStageCreate(windowStage: window.WindowStage): void {
    windowStage.getMainWindow().then((win: window.Window) => {
      AppWindowHost.mainWindow = win
      this.prepareWindow(win)
      watchWindow(win)
      if (this.contentReady) {
        this.hideDesktopDecor(win)
      }
    }).catch(() => {
    })
    windowStage.loadContent('pages/Index', (err: BusinessError) => {
      if (err.code) {
        return
      }
      this.contentReady = true
      const win = AppWindowHost.mainWindow
      if (win) {
        this.hideDesktopDecor(win)
      }
    })
  }

  onForeground(): void {
    const win = AppWindowHost.mainWindow
    if (win) {
      this.hideDesktopDecor(win)
    }
    AppWindowHost.foreground = true
    AppWindowHost.setWebActive(true)
    setTtsAppForeground(true)
    AppWindowHost.emit('resume', null)
    publishCurrentInsets()
  }

  onBackground(): void {
    AppWindowHost.foreground = false
    AppWindowHost.setWebActive(false)
    setTtsAppForeground(false)
  }

  private hideDesktopDecor(win: window.Window): void {
    if (deviceInfo.deviceType !== '2in1') {
      return
    }
    try {
      win.setWindowDecorVisible(false)
    } catch (_error) {
    }
    try {
      win.setWindowTitleButtonVisible(false, false, false)
    } catch (_error) {
    }
  }

  private prepareWindow(win: window.Window): void {
    const desktop = deviceInfo.deviceType === '2in1'
    if (desktop) {
      win.setWindowLayoutFullScreen(true).catch(() => {
      })
      win.setWindowLimits({
        minWidth: PC_MIN_WIDTH,
        minHeight: PC_MIN_HEIGHT,
        maxWidth: 0,
        maxHeight: 0,
      }).catch(() => {
      })
      win.resize(PC_WIDTH, PC_HEIGHT).catch(() => {
      })
      return
    }
    win.setWindowLayoutFullScreen(true).catch(() => {
    })
  }
}
