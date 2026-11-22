import { webview } from '@kit.ArkWeb'
import { NativeBridge } from '../bridge/NativeBridge'
import { DEV_SERVER_URL, WEB_DEBUG } from '../host/DebugConfig'
import { AppWindowHost } from '../host/AppWindowHost'
import { errorText, installLocalScheme, logWebError } from '../host/LocalScheme'

const PACKAGED_URL = 'https://localhost/index.html'

const isEditorMenu = (menuItems: TextMenuItem[]): boolean => {
  for (let index = 0; index < menuItems.length; index++) {
    const id = menuItems[index].id
    if (id.equals(TextMenuItemId.CUT) || id.equals(TextMenuItemId.PASTE)) {
      return true
    }
  }
  return false
}

const keepsSystemContextMenu = (event: OnContextMenuShowEvent): boolean => {
  const param = event.param
  if (param.isEditable()) {
    return true
  }
  if (param.getInputFieldType() !== ContextMenuInputFieldType.None) {
    return true
  }
  if (param.existsImageContents() || param.getMediaType() === ContextMenuMediaType.Image) {
    return true
  }
  return false
}

class ReaderEditMenu {
  onCreateMenu(menuItems: TextMenuItem[]): TextMenuItem[] {
    if (isEditorMenu(menuItems)) {
      return menuItems
    }
    return new Array<TextMenuItem>()
  }

  onMenuItemClick(menuItem: TextMenuItem, range: TextRange): boolean {
    void menuItem
    void range
    return false
  }
}

@Entry
@Component
struct Index {
  controller: webview.WebviewController = new webview.WebviewController()
  bridge: NativeBridge = new NativeBridge()
  editMenu: ReaderEditMenu = new ReaderEditMenu()
  pageUrl: string = DEV_SERVER_URL.length > 0 ? DEV_SERVER_URL : PACKAGED_URL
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
          AppWindowHost.markAttached()
          if (!this.packaged || this.schemeReady) {
            return
          }
          try {
            installLocalScheme(this.controller)
            this.schemeReady = true
          } catch (error) {
            logWebError(`install local scheme failed: ${errorText(error)}`)
          }
        })
        .onErrorReceive((event: OnErrorReceiveEvent) => {
          if (!this.packaged) {
            return
          }
          try {
            logWebError(`${event.request.getRequestUrl()} ${event.error.getErrorCode()} ${event.error.getErrorInfo()}`)
          } catch (error) {
            logWebError(`page error: ${errorText(error)}`)
          }
        })
        .editMenuOptions(this.editMenu)
        .onContextMenuShow((event: OnContextMenuShowEvent): boolean => {
          if (keepsSystemContextMenu(event)) {
            return false
          }
          event.result.closeContextMenu()
          return true
        })
        .width('100%')
        .height('100%')
    }
    .width('100%')
    .height('100%')
  }
}
