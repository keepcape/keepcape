import { common } from '@kit.AbilityKit'
import { webview } from '@kit.ArkWeb'
import { window } from '@kit.ArkUI'

export class AppWindowHost {
  static controller?: webview.WebviewController
  static mainWindow?: window.Window
  static abilityContext?: common.UIAbilityContext
  static attached: boolean = false

  static bind(controller: webview.WebviewController): void {
    AppWindowHost.controller = controller
    AppWindowHost.attached = false
  }

  static markAttached(): void {
    AppWindowHost.attached = true
  }

  static emit(event: string, payload: Object | null): void {
    const controller = AppWindowHost.controller
    if (!controller || !AppWindowHost.attached) {
      return
    }
    const script =
      `window.keepcapeHarmony && window.keepcapeHarmony.emit(${JSON.stringify(event)}, ${JSON.stringify(payload)})`
    try {
      controller.runJavaScript(script)
    } catch (_error) {
    }
  }

  static settle(id: string, ok: boolean, result: Object | string | number | boolean | null, error: string): void {
    const controller = AppWindowHost.controller
    if (!controller || !AppWindowHost.attached) {
      return
    }
    const payload = JSON.stringify({ id: id, ok: ok, result: result, error: error })
    try {
      controller.runJavaScript(`window.keepcapeHarmony && window.keepcapeHarmony.settle(${payload})`)
    } catch (_error) {
    }
  }
}
