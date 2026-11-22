import { deviceInfo } from '@kit.BasicServicesKit'
import { preferences } from '@kit.ArkData'
import { util } from '@kit.ArkTS'
import { display, window } from '@kit.ArkUI'
import { AppWindowHost } from '../host/AppWindowHost'

const DEVICE_STORE = 'keepcape'
const DEVICE_ID_KEY = 'deviceId'

class SafeInsets {
  top: number = 0
  right: number = 0
  bottom: number = 0
  left: number = 0
}

class DeviceProfile {
  deviceType: string = 'phone'
  osVersion: string = ''
  model: string = ''
  brand: string = ''
  id: string = ''
  arch: string = ''
  sdkApiVersion: number = 0
}

class CallArgs {
  hidden: boolean = false
  style: string = ''
}

class BridgeMessage {
  id: string = ''
  method: string = ''
  args: CallArgs | null = null
}

const pxToCss = (value: number): number => {
  let density = 1
  try {
    density = display.getDefaultDisplaySync().densityPixels
  } catch (_error) {
    density = 1
  }
  if (!density || density <= 0) {
    density = 1
  }
  return Math.round(value / density)
}

const INSET_SETTLE_MS = 200

let statusBarSettling: boolean = false
let insetSettleToken: number = 0
const reservedTopByOrientation: number[] = [0, 0, 0, 0]

const orientationIndex = (): number => {
  try {
    const value = display.getDefaultDisplaySync().orientation
    if (value === display.Orientation.LANDSCAPE) {
      return 1
    }
    if (value === display.Orientation.PORTRAIT_INVERTED) {
      return 2
    }
    if (value === display.Orientation.LANDSCAPE_INVERTED) {
      return 3
    }
  } catch (_error) {
  }
  return 0
}

const rememberTop = (topPx: number): void => {
  if (topPx <= 0) {
    return
  }
  reservedTopByOrientation[orientationIndex()] = topPx
}

const reservedTop = (): number => {
  const index = orientationIndex()
  const current = reservedTopByOrientation[index]
  if (current > 0) {
    return current
  }
  let fallback = 0
  for (let sampleIndex = 0; sampleIndex < reservedTopByOrientation.length; sampleIndex++) {
    const sample = reservedTopByOrientation[sampleIndex]
    if (sample > fallback) {
      fallback = sample
    }
  }
  return fallback
}

const snapshotVisibleTop = (): void => {
  const win = AppWindowHost.mainWindow
  if (!win) {
    return
  }
  try {
    const system = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM)
    const cutout = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT)
    rememberTop(Math.max(system.topRect.height, cutout.topRect.height))
  } catch (_error) {
  }
}

const holdInsets = (): void => {
  insetSettleToken += 1
  statusBarSettling = true
}

const layoutTop = (liveTop: number): number => {
  const reserved = reservedTop()
  if (statusBarSettling) {
    return reserved > 0 ? reserved : liveTop
  }
  if (liveTop > reserved) {
    rememberTop(liveTop)
  }
  return Math.max(liveTop, reservedTop())
}

const readInsets = (): SafeInsets => {
  const insets = new SafeInsets()
  const win = AppWindowHost.mainWindow
  if (!win) {
    return insets
  }
  try {
    const system = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_SYSTEM)
    const gesture = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_NAVIGATION_INDICATOR)
    const cutout = win.getWindowAvoidArea(window.AvoidAreaType.TYPE_CUTOUT)
    const liveTop = Math.max(system.topRect.height, cutout.topRect.height)
    insets.top = pxToCss(layoutTop(liveTop))
    insets.bottom = pxToCss(Math.max(system.bottomRect.height, gesture.bottomRect.height))
    insets.left = pxToCss(Math.max(system.leftRect.width, cutout.leftRect.width))
    insets.right = pxToCss(Math.max(system.rightRect.width, cutout.rightRect.width))
  } catch (_error) {
  }
  return insets
}

const publishInsets = (): void => {
  if (deviceInfo.deviceType === '2in1') {
    return
  }
  AppWindowHost.emit('safeInsets', readInsets())
}

const releaseInsets = (): void => {
  insetSettleToken += 1
  const token = insetSettleToken
  statusBarSettling = true
  setTimeout(() => {
    if (token !== insetSettleToken) {
      return
    }
    statusBarSettling = false
    publishInsets()
  }, INSET_SETTLE_MS)
}

const readDeviceId = (): string => {
  const context = AppWindowHost.abilityContext
  if (!context) {
    return util.generateRandomUUID()
  }
  try {
    const store = preferences.getPreferencesSync(context, { name: DEVICE_STORE })
    const current = store.getSync(DEVICE_ID_KEY, '') as string
    if (current.length > 0) {
      return current
    }
    const created = util.generateRandomUUID()
    store.putSync(DEVICE_ID_KEY, created)
    store.flush()
    return created
  } catch (_error) {
    return util.generateRandomUUID()
  }
}

const readProfile = (): DeviceProfile => {
  const profile = new DeviceProfile()
  profile.deviceType = deviceInfo.deviceType
  profile.osVersion = deviceInfo.osFullName
  profile.model = deviceInfo.productModel
  profile.brand = deviceInfo.brand
  profile.arch = deviceInfo.abiList
  profile.sdkApiVersion = deviceInfo.sdkApiVersion
  profile.id = readDeviceId()
  return profile
}

const windowStatus = (): window.WindowStatusType | undefined => {
  const win = AppWindowHost.mainWindow
  if (!win) {
    return undefined
  }
  try {
    return win.getWindowStatus()
  } catch (_error) {
    return undefined
  }
}

const readArgs = (args: CallArgs | null): CallArgs => {
  if (args == null) {
    return new CallArgs()
  }
  return args
}

export class NativeBridge {
  post(raw: string): void {
    let parsed: BridgeMessage
    try {
      parsed = JSON.parse(raw) as BridgeMessage
    } catch (_error) {
      return
    }
    const id = parsed.id ?? ''
    const method = parsed.method ?? ''
    const args = readArgs(parsed.args)
    if (method === 'beginMove') {
      const win = AppWindowHost.mainWindow
      if (win) {
        try {
          win.startMoving()
        } catch (_error) {
        }
      }
      AppWindowHost.settle(id, true, null, '')
      return
    }
    this.dispatch(id, method, args)
  }

  private dispatch(id: string, method: string, args: CallArgs): void {
    this.run(id, method, args).then((result: Object | string | number | boolean | null) => {
      AppWindowHost.settle(id, true, result, '')
    }).catch((error: Object) => {
      const message = error instanceof Error ? error.message : 'Harmony call failed'
      AppWindowHost.settle(id, false, null, message)
    })
  }

  private async run(id: string, method: string, args: CallArgs): Promise<Object | string | number | boolean | null> {
    void id
    if (method === 'getDevice') {
      return readProfile()
    }
    if (method === 'getSafeInsets') {
      return readInsets()
    }
    if (method === 'setStatusBarHidden') {
      await this.setStatusBarHidden(args)
      return null
    }
    if (method === 'setStatusBarStyle') {
      await this.setStatusBarStyle(args)
      return null
    }
    if (method === 'exitApp') {
      await AppWindowHost.abilityContext?.terminateSelf()
      return null
    }
    if (method === 'windowMinimize') {
      await AppWindowHost.mainWindow?.minimize()
      return null
    }
    if (method === 'windowMaximize') {
      await AppWindowHost.mainWindow?.maximize()
      return null
    }
    if (method === 'windowRestore') {
      await AppWindowHost.mainWindow?.recover()
      return null
    }
    if (method === 'windowToggleMaximized') {
      if (windowStatus() === window.WindowStatusType.MAXIMIZE) {
        await AppWindowHost.mainWindow?.recover()
      } else {
        await AppWindowHost.mainWindow?.maximize()
      }
      return null
    }
    if (method === 'windowClose') {
      await AppWindowHost.abilityContext?.terminateSelf()
      return null
    }
    if (method === 'windowQueryMaximized') {
      return windowStatus() === window.WindowStatusType.MAXIMIZE
    }
    if (method === 'windowQueryFullscreen') {
      return windowStatus() === window.WindowStatusType.FULL_SCREEN
    }
    if (method === 'windowQueryCaptionSide') {
      return 'right'
    }
    if (method === 'windowEnterFullscreen') {
      await AppWindowHost.mainWindow?.setWindowLayoutFullScreen(true)
      await AppWindowHost.mainWindow?.maximize()
      return null
    }
    if (method === 'windowExitFullscreen') {
      await AppWindowHost.mainWindow?.recover()
      return null
    }
    throw new Error(`Unknown Harmony method: ${method}`)
  }

  private async setStatusBarHidden(args: CallArgs): Promise<void> {
    if (args.hidden) {
      snapshotVisibleTop()
    }
    holdInsets()
    await AppWindowHost.mainWindow?.setSpecificSystemBarEnabled('status', !args.hidden)
    releaseInsets()
    publishInsets()
  }

  private async setStatusBarStyle(args: CallArgs): Promise<void> {
    const dark = args.style === 'dark'
    await AppWindowHost.mainWindow?.setWindowSystemBarProperties({
      statusBarContentColor: dark ? '#FFFFFFFF' : '#FF000000',
    })
  }
}

export const watchWindow = (win: window.Window): void => {
  win.on('avoidAreaChange', () => {
    publishInsets()
  })
  win.on('windowSizeChange', () => {
    AppWindowHost.emit('bounds', null)
  })
}

export const publishCurrentInsets = (): void => {
  publishInsets()
}
