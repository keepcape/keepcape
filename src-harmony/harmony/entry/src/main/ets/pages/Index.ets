import { webview } from '@kit.ArkWeb'
import { NativeBridge } from '../bridge/NativeBridge'
import { DEV_SERVER_URL, WEB_DEBUG } from '../host/DebugConfig'
import { AppWindowHost } from '../host/AppWindowHost'
import { installLocalScheme } from '../host/LocalScheme'

const PACKAGED_URL = 'https://localhost/index.html'

@Entry
@Component
struct Index {
  controller: webview.WebviewController = new webview.WebviewController()
  bridge: NativeBridge = new NativeBridge()
  pageUrl: string = DEV_SERVER_URL.length > 0 ? DEV_SERVER_URL : 'about:blank'
  packaged: boolean = DEV_SERVER_URL.length === 0
  schemeReady: boolean = false

  aboutToAppear(): void {
    AppWindowHost.bind(this.controller)
    if (WEB_DEBUG) {
      webview.WebviewController.setWebDebuggingAccess(true)
    }
  }

  build() {
    Column() {
      Web({ src: this.pageUrl, controller: this.controller })
        .javaScriptAccess(true)
        .domStorageAccess(true)
        .databaseAccess(true)
        .fileAccess(true)
        .imageAccess(true)
        .onlineImageAccess(true)
        .mixedMode(MixedMode.All)
        .javaScriptProxy({
          object: this.bridge,
          name: 'keepcapeNative',
          methodList: ['post'],
          controller: this.controller,
        })
        .onControllerAttached(() => {
          if (!this.packaged || this.schemeReady) {
            return
          }
          this.schemeReady = true
          try {
            installLocalScheme(this.controller)
          } catch (_error) {
          }
          this.controller.loadUrl(PACKAGED_URL)
        })
        .width('100%')
        .height('100%')
    }
    .width('100%')
    .height('100%')
  }
}
