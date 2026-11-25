import { webview } from '@kit.ArkWeb'
import { display, window } from '@kit.ArkUI'
import { NativeBridge } from '../bridge/NativeBridge'
import { DEV_SERVER_URL, WEB_DEBUG } from '../host/DebugConfig'
import { AppWindowHost, OauthUrlPayload } from '../host/AppWindowHost'
import { errorText, installLocalScheme, logWebError } from '../host/LocalScheme'

const PACKAGED_URL = 'https://localhost/index.html'
const OAUTH_USER_AGENT =
  'Mozilla/5.0 (Linux; Android 14; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'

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
  oauthController: webview.WebviewController = new webview.WebviewController()
  bridge: NativeBridge = new NativeBridge()
  editMenu: ReaderEditMenu = new ReaderEditMenu()
  pageUrl: string = DEV_SERVER_URL.length > 0 ? DEV_SERVER_URL : PACKAGED_URL
  packaged: boolean = DEV_SERVER_URL.length === 0
  schemeReady: boolean = false
  @State oauthVisible: boolean = false
  @State oauthUrl: string = ''
  @State oauthTop: number = 0

  aboutToAppear(): void {
    AppWindowHost.bind(this.controller)
    const page = AppWindowHost.oauthPage
    page.bound = true
    page.open = (url: string): void => {
      this.showOauth(url)
    }
    page.close = (): void => {
      this.hideOauth()
    }
    page.consumeBack = (): boolean => {
      return this.consumeOauthBack()
    }
    if (WEB_DEBUG) {
      webview.WebviewController.setWebDebuggingAccess(true)
    }
  }

  aboutToDisappear(): void {
    const page = AppWindowHost.oauthPage
    page.bound = false
    page.open = (_url: string): void => {
    }
    page.close = (): void => {
    }
    page.consumeBack = (): boolean => false
  }

  showOauth(url: string): void {
    this.oauthTop = this.readTopInsetVp()
    if (this.oauthVisible) {
      this.oauthUrl = url
      try {
        this.oauthController.loadUrl(url)
      } catch (_error) {
      }
      return
    }
    this.oauthController = new webview.WebviewController()
    this.oauthUrl = url
    this.oauthVisible = true
  }

  hideOauth(): void {
    this.oauthVisible = false
    this.oauthUrl = ''
  }

  consumeOauthBack(): boolean {
    if (!this.oauthVisible) {
      return false
    }
    this.dismissOauth()
    return true
  }

  dismissOauth(): void {
    if (!this.oauthVisible) {
      return
    }
    this.hideOauth()
    AppWindowHost.emit('oauthClosed', null)
  }

  publishOauthUrl(url: string): void {
    if (!this.oauthVisible || url.length === 0) {
      return
    }
    const payload = new OauthUrlPayload()
    payload.url = url
    AppWindowHost.emit('oauthNavigated', payload)
  }

  readTopInsetVp(): number {
    const win = AppWindowHost.mainWindow
    if (!win) {
      return 0
    }
    let top = 0
    try {
      const system = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM)
      const cutout = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT)
      top = Math.max(system.topRect.height, cutout.topRect.height)
    } catch (_error) {
      top = 0
    }
    let density = 1
    try {
      density = display.getDefaultDisplaySync().densityPixels
    } catch (_error) {
      density = 1
    }
    if (!(density > 0)) {
      density = 1
    }
    return Math.round(top / density)
  }

  build() {
    Stack() {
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

      if (this.oauthVisible) {
        Column() {
          Row() {
            Button($r('app.string.oauth_back'))
              .fontSize(16)
              .fontColor('#FF1F1F1F')
              .backgroundColor(Color.Transparent)
              .onClick(() => {
                this.dismissOauth()
              })
          }
          .width('100%')
          .height(48)
          .justifyContent(FlexAlign.Start)
          .padding({ left: 8, right: 8 })

          Web({ src: this.oauthUrl, controller: this.oauthController })
            .javaScriptAccess(true)
            .domStorageAccess(true)
            .databaseAccess(true)
            .imageAccess(true)
            .onlineImageAccess(true)
            .mixedMode(MixedMode.All)
            .userAgent(OAUTH_USER_AGENT)
            .onControllerAttached(() => {
              try {
                this.oauthController.setCustomUserAgent(OAUTH_USER_AGENT)
              } catch (_error) {
              }
            })
            .onPageBegin((event: OnPageBeginEvent) => {
              this.publishOauthUrl(event.url)
            })
            .onPageEnd((event: OnPageEndEvent) => {
              this.publishOauthUrl(event.url)
            })
            .onErrorReceive((event: OnErrorReceiveEvent) => {
              try {
                logWebError(`oauth ${event.request.getRequestUrl()} ${event.error.getErrorCode()} ${event.error.getErrorInfo()}`)
              } catch (error) {
                logWebError(`oauth page error: ${errorText(error)}`)
              }
            })
            .width('100%')
            .layoutWeight(1)
        }
        .width('100%')
        .height('100%')
        .padding({ top: this.oauthTop })
        .backgroundColor(Color.White)
      }
    }
    .width('100%')
    .height('100%')
  }
}
