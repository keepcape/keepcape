import BuildProfile from 'BuildProfile'
import { webview } from '@kit.ArkWeb'
import { display, window } from '@kit.ArkUI'
import { NativeBridge } from '../bridge/NativeBridge'
import { DEV_SERVER_URL } from '../host/DebugConfig'
import { AppWindowHost, OauthUrlPayload } from '../host/AppWindowHost'
import { flushOpenFiles } from '../host/IncomingFile'
import { isExternalWebUrl } from '../host/BrowserUrl'
import { dispatchSystemBack } from '../host/SystemBack'
import { isMailtoUrl, openSystemMail } from '../host/SystemMail'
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

const setControllerActive = (controller: webview.WebviewController, active: boolean): void => {
  try {
    if (active) {
      controller.onActive()
    } else {
      controller.onInactive()
    }
  } catch (_error) {
  }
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
  @State browserCanBack: boolean = false
  @State browserCanForward: boolean = false
  oauthSession: boolean = false
  oauthAttached: boolean = false
  pageLoaded: boolean = false
  readerPaused: boolean = false
  oauthPaused: boolean = false
  pageStack: NavPathStack = new NavPathStack()

  aboutToAppear(): void {
    if (this.pageStack.size() === 0) {
      this.pageStack.pushPathByName('reader', null, false)
    }
    AppWindowHost.bind(this.controller)
    AppWindowHost.setWebActive = (active: boolean): void => {
      this.applyWebActive(active)
    }
    const page = AppWindowHost.oauthPage
    page.bound = true
    page.open = (url: string, oauth: boolean): void => {
      this.showOauth(url, oauth)
    }
    page.close = (): void => {
      this.hideOauth()
    }
    page.consumeBack = (): boolean => {
      return this.consumeOauthBack()
    }
    if (BuildProfile.DEBUG) {
      webview.WebviewController.setWebDebuggingAccess(true)
    }
  }

  aboutToDisappear(): void {
    AppWindowHost.setWebActive = (_active: boolean): void => {
    }
    const page = AppWindowHost.oauthPage
    page.bound = false
    page.open = (_url: string, _oauth: boolean): void => {
    }
    page.close = (): void => {
    }
    page.consumeBack = (): boolean => false
  }

  showOauth(url: string, oauth: boolean): void {
    this.oauthSession = oauth
    this.oauthTop = this.readTopInsetVp()
    if (this.oauthVisible) {
      this.oauthUrl = url
      try {
        this.oauthController.loadUrl(url)
      } catch (_error) {
      }
      return
    }
    this.oauthAttached = false
    this.oauthPaused = false
    this.oauthController = new webview.WebviewController()
    this.browserCanBack = false
    this.browserCanForward = false
    this.oauthUrl = url
    this.oauthVisible = true
  }

  hideOauth(): void {
    this.oauthVisible = false
    this.oauthUrl = ''
    this.oauthSession = false
    this.oauthAttached = false
    this.oauthPaused = false
    this.browserCanBack = false
    this.browserCanForward = false
  }

  onReaderPageEnd(): void {
    this.pageLoaded = true
    if (!AppWindowHost.foreground) {
      this.applyWebActive(false)
    }
  }

  applyWebActive(active: boolean): void {
    if (!this.pageLoaded) {
      return
    }
    if (AppWindowHost.attached) {
      if (active) {
        if (this.readerPaused) {
          setControllerActive(this.controller, true)
          this.readerPaused = false
        }
      } else if (!this.readerPaused) {
        setControllerActive(this.controller, false)
        this.readerPaused = true
      }
    }
    if (!this.oauthVisible || !this.oauthAttached) {
      return
    }
    if (active) {
      if (!this.oauthPaused) {
        return
      }
      setControllerActive(this.oauthController, true)
      this.oauthPaused = false
      return
    }
    if (this.oauthPaused) {
      return
    }
    setControllerActive(this.oauthController, false)
    this.oauthPaused = true
  }

  consumeOauthBack(): boolean {
    if (!this.oauthVisible) {
      return false
    }
    this.dismissOauth()
    return true
  }

  refreshBrowserHistory(): void {
    let back = false
    let forward = false
    try {
      back = this.oauthController.accessBackward()
      forward = this.oauthController.accessForward()
    } catch (_error) {
      back = false
      forward = false
    }
    this.browserCanBack = back
    this.browserCanForward = forward
  }

  browseBackward(): void {
    try {
      if (this.oauthController.accessBackward()) {
        this.oauthController.backward()
      }
    } catch (_error) {
    }
  }

  browseForward(): void {
    try {
      if (this.oauthController.accessForward()) {
        this.oauthController.forward()
      }
    } catch (_error) {
    }
  }

  dismissOauth(): void {
    if (!this.oauthVisible) {
      return
    }
    const notifyOauth = this.oauthSession
    this.hideOauth()
    if (notifyOauth) {
      AppWindowHost.emit('oauthClosed', null)
      return
    }
    AppWindowHost.emit('browserClosed', null)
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

  @Builder
  readerDestination(name: string, param: Object) {
    NavDestination() {
      this.readerBody()
    }
    .hideTitleBar(true)
    .hideBackButton(true)
    .onBackPressed((): boolean => {
      void name
      void param
      dispatchSystemBack()
      return true
    })
  }

  build() {
    Navigation(this.pageStack) {
    }
    .navDestination(this.readerDestination)
    .hideTitleBar(true)
    .hideToolBar(true)
    .hideBackButton(true)
    .mode(NavigationMode.Stack)
    .width('100%')
    .height('100%')
  }

  @Builder
  readerBody() {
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
          flushOpenFiles()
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
        .onPageEnd((event: OnPageEndEvent) => {
          void event
          this.onReaderPageEnd()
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
        .onOverrideUrlLoading((request: WebResourceRequest): boolean => {
          let target = ''
          let mainFrame = false
          try {
            target = request.getRequestUrl()
            mainFrame = request.isMainFrame()
          } catch (_error) {
            return false
          }
          if (!mainFrame) {
            return false
          }
          if (isMailtoUrl(target)) {
            openSystemMail(target).catch((_error: Error) => {
              return undefined
            })
            return true
          }
          if (!isExternalWebUrl(target)) {
            return false
          }
          this.showOauth(target, false)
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
            Blank()
            Button() {
              SymbolGlyph($r('sys.symbol.arrow_left'))
                .fontSize(22)
                .fontColor([this.browserCanBack ? '#FF1F1F1F' : '#FFC4C4C4'])
            }
            .width(40)
            .height(40)
            .backgroundColor(Color.Transparent)
            .enabled(this.browserCanBack)
            .accessibilityText($r('app.string.oauth_history_back'))
            .onClick(() => {
              this.browseBackward()
            })
            Button() {
              SymbolGlyph($r('sys.symbol.arrow_right'))
                .fontSize(22)
                .fontColor([this.browserCanForward ? '#FF1F1F1F' : '#FFC4C4C4'])
            }
            .width(40)
            .height(40)
            .backgroundColor(Color.Transparent)
            .enabled(this.browserCanForward)
            .accessibilityText($r('app.string.oauth_history_forward'))
            .onClick(() => {
              this.browseForward()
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
              this.oauthAttached = true
              if (this.pageLoaded && !AppWindowHost.foreground && !this.oauthPaused) {
                setControllerActive(this.oauthController, false)
                this.oauthPaused = true
              }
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
              this.refreshBrowserHistory()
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
