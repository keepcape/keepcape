import { getAppNotifier } from '@/notifier/getAppNotifier'
import type { IDevice } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { ISimpleIdProvider } from '@foxycape/core/kernal/services/identity/ISimpleIdProvider'
import type { IOauthAuthorize } from '@/account/WebOauthAuthorize'
import type { IFileImporter } from '@/bookshelf/import'
import type { AppConfigFile } from '@/config/appConfig'
import type { IFileVisitor } from '@/fileVisitor'
import type { HostContext, HostServices } from '@/hostContext'
import type { DomNotifier } from '@/notifier/DomNotifier'
import type { IUrlOpener } from '@/urlHandlers/IUrlOpener'
import type { IAppWindow } from '@/window/IAppWindow'
import { AppHost } from '@/AppHost'
import { exitContentFullscreen } from '@/mediaTypes/html/renderer/exitContentFullscreen'
import { useMobileHistoryStack } from '@/composables/useMobileHistoryStack'
import { HarmonyAppWindow } from './HarmonyAppWindow'
import {
  callHarmony,
  isHarmonyShell,
  onHarmonyEvent,
  type HarmonyInsets,
} from './HarmonyBridge'
import { HarmonyDevice } from './HarmonyDevice'
import { HarmonyOauthAuthorize } from './HarmonyOauthAuthorize'
import { HarmonyUrlOpener } from './HarmonyUrlOpener'
import { runHarmonyBack } from './harmonyBack'

const DRAG_STRIP_PX = 48
const DRAG_THRESHOLD_PX = 4

const applyInsets = (insets: HarmonyInsets) => {
  const root = document.documentElement
  root.style.setProperty('--safe-area-inset-top', `${insets.top}px`)
  root.style.setProperty('--safe-area-inset-right', `${insets.right}px`)
  root.style.setProperty('--safe-area-inset-bottom', `${insets.bottom}px`)
  root.style.setProperty('--safe-area-inset-left', `${insets.left}px`)
}

const isInteractiveTarget = (target: EventTarget | null) =>
  target instanceof Element &&
  target.closest('button, a, input, textarea, select, [role="button"]') != null

export class HarmonyAppHost extends AppHost {
  private harmonyDevice?: HarmonyDevice
  private harmonyHttp?: IHttpClient
  private harmonyFiles?: IFileVisitor
  private desktop = false
  /** Dark when the reading surface behind the system bars is dark. Null follows the app theme. */
  private systemBarsContentDark: boolean | null = null
  private applySystemBars?: () => void

  protected override async getHttpClient() {
    if (!isHarmonyShell()) {
      return super.getHttpClient()
    }
    if (!this.harmonyHttp) {
      const { HarmonyHttpClient } = await import('./HarmonyHttpClient')
      this.harmonyHttp = new HarmonyHttpClient()
    }
    return this.harmonyHttp
  }

  protected override async getDevice(): Promise<IDevice> {
    if (!isHarmonyShell()) {
      return super.getDevice()
    }
    if (!this.harmonyDevice) {
      this.harmonyDevice = new HarmonyDevice()
      await this.harmonyDevice.hydrate()
      this.desktop = this.harmonyDevice.getDeviceType() === 'desktop'
    }
    return this.harmonyDevice
  }

  protected override supportChooseDirectories() {
    return false
  }

  protected override async createFileVisitor(services: HostServices): Promise<IFileVisitor> {
    const { HarmonyFileVisitor } = await import('./HarmonyFileVisitor')
    const visitor = new HarmonyFileVisitor(services.httpClient, services.storage.kv, await this.createOpfsWorker())
    this.harmonyFiles = visitor
    return visitor
  }

  protected override createTtsFactory(): HostContext['createTts'] {
    return async () => {
      const visitor = this.harmonyFiles
      if (!visitor) {
        throw new Error('Harmony file visitor is unavailable')
      }
      const { createHarmonyTts } = await import('./createHarmonyTts')
      return createHarmonyTts(visitor)
    }
  }

  protected override async createFileImporter(
    fileVisitor: IFileVisitor,
    simpleIdProvider: ISimpleIdProvider,
  ): Promise<IFileImporter> {
    const { HarmonyFileImporter } = await import('./HarmonyFileImporter')
    return new HarmonyFileImporter(fileVisitor, simpleIdProvider)
  }

  protected override async isWXAppInstalled() {
    return false
  }

  protected override usesEmbeddedOauth() {
    return isHarmonyShell()
  }

  protected override createUrlOpener(): IUrlOpener {
    return new HarmonyUrlOpener()
  }

  protected override createOauthAuthorize(deps: {
    apiClient: HostServices['apiClient']
    account: HostServices['account']
    events: HostServices['events']
    notifier: DomNotifier
    registerDevice?: () => Promise<void>
    fileConfig: AppConfigFile
  }): IOauthAuthorize {
    return new HarmonyOauthAuthorize({
      apiClient: deps.apiClient,
      account: deps.account,
      events: deps.events,
    })
  }

  protected override createAppWindow(): IAppWindow | undefined {
    if (!this.desktop) {
      return undefined
    }
    return new HarmonyAppWindow()
  }

  protected override async setSystemStatusBarHidden(hidden: boolean) {
    if (!isHarmonyShell() || this.desktop) {
      return
    }
    await callHarmony('setStatusBarHidden', { hidden }).catch(() => undefined)
  }

  protected override async setSystemBarsContentStyle(style: 'dark' | 'light' | null) {
    this.systemBarsContentDark = style === null ? null : style === 'dark'
    this.applySystemBars?.()
  }

  protected override async onStarted(context: HostContext) {
    if (!isHarmonyShell()) {
      return
    }
    this.bindSystemBars(context)
    this.bindShellEvents(context)
    if (!this.desktop) {
      const insets = await callHarmony<HarmonyInsets>('getSafeInsets').catch(() => undefined)
      if (insets) {
        applyInsets(insets)
      }
    } else {
      this.bindWindowDrag()
    }
  }

  private bindSystemBars = (context: HostContext) => {
    this.applySystemBars = () => {
      if (this.desktop) {
        return
      }
      const appDark =
        context.settings.getResolvedColorScheme(context.device.getOSThemeName()) === 'dark'
      const isDark = this.systemBarsContentDark ?? appDark
      void callHarmony('setStatusBarStyle', { style: isDark ? 'dark' : 'light' }).catch(() => undefined)
    }
    this.applySystemBars()
    context.settings.subscribe((change) => {
      if (change?.namespace && change.namespace !== 'appearance') {
        return
      }
      this.applySystemBars?.()
    })
  }

  private bindShellEvents = (context: HostContext) => {
    let lastBack = 0
    onHarmonyEvent((event, payload) => {
      if (event === 'resume') {
        context.cloudSynchronizer.onAppForeground()
        return
      }
      if (event === 'safeInsets' && !this.desktop) {
        applyInsets(payload as HarmonyInsets)
        return
      }
      if (event !== 'back') {
        return
      }
      void this.handleBack(context, payload, () => lastBack, (value) => {
        lastBack = value
      })
    })
  }

  private handleBack = async (
    context: HostContext,
    payload: unknown,
    readLast: () => number,
    writeLast: (value: number) => void,
  ) => {
    await runHarmonyBack(payload, {
      exitFullscreen: exitContentFullscreen,
      popHistoryLayer: () => useMobileHistoryStack().popHistoryLayer(),
      historyBack: () => {
        window.history.back()
      },
      hasWorkspace: async () => {
        const { useWorkspaceStore } = await import('@/stores/useWorkspaceStore')
        return useWorkspaceStore().hasOpenedWorkspace
      },
      exitWorkspace: async () => {
        const { useWorkspaceStore } = await import('@/stores/useWorkspaceStore')
        await useWorkspaceStore().exitWorkspace()
      },
      exitApp: () => callHarmony('exitApp').catch(() => undefined),
      notifyExit: () => {
        getAppNotifier().info(context.locale.getText('share_prompt_exit', '再按一次返回键，退出应用程序'))
      },
      now: () => Date.now(),
      readLast,
      writeLast,
    })
  }

  private bindWindowDrag = () => {
    let pending = false
    let startX = 0
    let startY = 0
    const stop = () => {
      pending = false
    }
    window.addEventListener('mousedown', (event) => {
      if (event.button !== 0 || event.clientY > DRAG_STRIP_PX) {
        return
      }
      if (isInteractiveTarget(event.target)) {
        return
      }
      pending = true
      startX = event.clientX
      startY = event.clientY
    })
    window.addEventListener('mousemove', (event) => {
      if (!pending || (event.buttons & 1) === 0) {
        return
      }
      const dx = event.clientX - startX
      const dy = event.clientY - startY
      if (dx * dx + dy * dy < DRAG_THRESHOLD_PX * DRAG_THRESHOLD_PX) {
        return
      }
      pending = false
      void callHarmony('beginMove').catch(() => undefined)
    })
    window.addEventListener('mouseup', stop)
    window.addEventListener('blur', stop)
  }
}
