import { common } from '@kit.AbilityKit'
import { webview } from '@kit.ArkWeb'
import { window } from '@kit.ArkUI'

export class AppWindowHost {
  static controller?: webview.WebviewController
  static mainWindow?: window.Window
  static abilityContext?: common.UIAbilityContext

  static bind(controller: webview.WebviewController): void {
    AppWindowHost.controller = controller
  }

  static emit(event: string, payload: Object | null): void {
    const controller = AppWindowHost.controller
    if (!controller) {
      return
    }
    const script =
      `window.keepcapeHarmony && window.keepcapeHarmony.emit(${JSON.stringify(event)}, ${JSON.stringify(payload)})`
    controller.runJavaScript(script)
  }

  static settle(id: string, ok: boolean, result: Object | string | number | boolean | null, error: string): void {
    const controller = AppWindowHost.controller
    if (!controller) {
      return
    }
    const payload = JSON.stringify({ id: id, ok: ok, result: result, error: error })
    controller.runJavaScript(`window.keepcapeHarmony && window.keepcapeHarmony.settle(${payload})`)
  }
}
