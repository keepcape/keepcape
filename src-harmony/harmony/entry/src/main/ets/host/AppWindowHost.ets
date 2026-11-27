import { common } from '@kit.AbilityKit'
import { webview } from '@kit.ArkWeb'
import { window } from '@kit.ArkUI'

export class OauthUrlPayload {
  url: string = ''
}

/** The reader page registers these so authorization never loads inside the main Web. */
export class OauthPageBridge {
  bound: boolean = false
  open: (url: string, oauth: boolean) => void = (_url: string, _oauth: boolean): void => {
  }
  close: () => void = (): void => {
  }
  consumeBack: () => boolean = (): boolean => false
}

export class AppWindowHost {
  static controller?: webview.WebviewController
  static mainWindow?: window.Window
  static abilityContext?: common.UIAbilityContext
  static attached: boolean = false
  /** True until the ability reports it has left the foreground. */
  static foreground: boolean = true
  static oauthPage: OauthPageBridge = new OauthPageBridge()
  /** The reader page pauses and resumes its Web components with the ability. */
  static setWebActive: (active: boolean) => void = (_active: boolean): void => {
  }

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
