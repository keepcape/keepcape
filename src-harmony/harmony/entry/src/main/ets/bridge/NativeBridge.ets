import { common, wantConstant } from '@kit.AbilityKit'
import { deviceInfo } from '@kit.BasicServicesKit'
import { preferences, uniformTypeDescriptor } from '@kit.ArkData'
import { fileIo, fileUri, picker } from '@kit.CoreFileKit'
import { photoAccessHelper } from '@kit.MediaLibraryKit'
import { systemShare } from '@kit.ShareKit'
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
  data: string = ''
  fileName: string = ''
  mimeType: string = ''
  url: string = ''
}

class SavedFile {
  uri: string = ''
}

class ErrorWithCode extends Error {
  code: number = 0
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

const requireContext = (): common.UIAbilityContext => {
  const context = AppWindowHost.abilityContext
  if (!context) {
    throw new Error('Unable to access the file')
  }
  return context
}

const savedFile = (uri: string): SavedFile => {
  const result = new SavedFile()
  result.uri = uri
  return result
}

const isCancel = (error: Object): boolean => {
  const coded = error as ErrorWithCode
  if (coded.code === 1008702001 || coded.code === 1008700003 || coded.code === 13900042) {
    return true
  }
  const message = error instanceof Error ? error.message : ''
  return /abort|cancel|refus/i.test(message)
}

const safeName = (fileName: string, fallback: string): string => {
  const cleaned = fileName.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
  const slash = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'))
  const name = slash >= 0 ? cleaned.substring(slash + 1) : cleaned
  return name.length > 0 ? name : fallback
}

const extensionOf = (fileName: string): string => {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0 || dot === fileName.length - 1) {
    return ''
  }
  return fileName.substring(dot).toLowerCase()
}

const galleryExtension = (fileName: string, mimeType: string): string => {
  const extension = extensionOf(fileName)
  if (extension === '.jpg' || extension === '.jpeg' || mimeType === 'image/jpeg') {
    return 'jpg'
  }
  if (extension === '.gif' || mimeType === 'image/gif') {
    return 'gif'
  }
  if (extension === '.webp' || mimeType === 'image/webp') {
    return 'webp'
  }
  if (extension === '.bmp' || mimeType === 'image/bmp') {
    return 'bmp'
  }
  return 'png'
}

const titleOf = (fileName: string): string => {
  const extension = extensionOf(fileName)
  if (extension.length === 0) {
    return fileName
  }
  return fileName.substring(0, fileName.length - extension.length)
}

const GALLERY_TITLE_LIMIT = 80

const isCjk = (code: number): boolean => code >= 0x4e00 && code <= 0x9fff

const isGalleryStart = (code: number): boolean => {
  if (code >= 48 && code <= 57) {
    return true
  }
  if (code >= 65 && code <= 90 || code >= 97 && code <= 122) {
    return true
  }
  return code === 95 || isCjk(code)
}

const isGalleryBody = (code: number): boolean => {
  if (isGalleryStart(code)) {
    return true
  }
  return code === 32 || code === 45 || code === 40 || code === 41 || code === 0xff08 || code === 0xff09
}

/** Media library rejects titles outside this set and then never finishes the save dialog. */
const galleryTitle = (fileName: string): string => {
  const stem = titleOf(fileName)
  let started = false
  let title = ''
  for (let index = 0; index < stem.length && title.length < GALLERY_TITLE_LIMIT; index++) {
    const code = stem.charCodeAt(index)
    if (!started) {
      if (!isGalleryStart(code)) {
        continue
      }
      started = true
      title += stem.charAt(index)
      continue
    }
    title += isGalleryBody(code) ? stem.charAt(index) : '_'
  }
  return title.length > 0 ? title : 'image'
}

const decodeBase64 = (data: string): Uint8Array => {
  const comma = data.indexOf(',')
  const payload = data.startsWith('data:') && comma >= 0 ? data.substring(comma + 1) : data
  if (payload.length === 0) {
    throw new Error('Unable to access the file')
  }
  const helper = new util.Base64Helper()
  return helper.decodeSync(payload)
}

const exactBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  return copy.buffer
}

const writeBytes = (path: string, bytes: Uint8Array): void => {
  const file = fileIo.openSync(path, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC)
  try {
    fileIo.writeSync(file.fd, exactBuffer(bytes))
  } finally {
    fileIo.closeSync(file)
  }
}

const removeFile = (path: string): void => {
  if (path.length === 0) {
    return
  }
  try {
    fileIo.unlinkSync(path)
  } catch (_error) {
  }
}

const cachePath = (context: common.UIAbilityContext, fileName: string): string => {
  return `${context.cacheDir}/${fileName}`
}

let stagedSharePath: string = ''
let stagedShareUri: string = ''

const saveImage = async (args: CallArgs): Promise<SavedFile> => {
  const context = requireContext()
  const bytes = decodeBase64(args.data)
  const fileName = safeName(args.fileName, 'image.png')
  const path = cachePath(context, fileName)
  writeBytes(path, bytes)
  try {
    const helper = photoAccessHelper.getPhotoAccessHelper(context)
    const config: photoAccessHelper.PhotoCreationConfig = {
      title: galleryTitle(fileName),
      fileNameExtension: galleryExtension(fileName, args.mimeType),
      photoType: photoAccessHelper.PhotoType.IMAGE,
      subtype: photoAccessHelper.PhotoSubtype.DEFAULT,
    }
    const created = await helper.showAssetsCreationDialog([fileUri.getUriFromPath(path)], [config])
    if (created.length === 0) {
      return savedFile('')
    }
    const uri = created[0] ?? ''
    if (uri.length === 0) {
      return savedFile('')
    }
    const opened = fileIo.openSync(uri, fileIo.OpenMode.WRITE_ONLY)
    try {
      fileIo.writeSync(opened.fd, exactBuffer(bytes))
    } finally {
      fileIo.closeSync(opened)
    }
    return savedFile(uri)
  } catch (error) {
    const caught = error as Object
    if (isCancel(caught)) {
      return savedFile('')
    }
    throw caught instanceof Error ? caught : new Error('Unable to access the file')
  } finally {
    removeFile(path)
  }
}

const saveDocument = async (args: CallArgs): Promise<SavedFile> => {
  const context = requireContext()
  const bytes = decodeBase64(args.data)
  const fileName = safeName(args.fileName, 'export.md')
  const path = cachePath(context, `tmp-${fileName}`)
  writeBytes(path, bytes)
  try {
    const documentPicker = new picker.DocumentViewPicker(context)
    const options = new picker.DocumentSaveOptions()
    options.newFileNames = [fileName]
    const suffix = extensionOf(fileName)
    options.fileSuffixChoices = [suffix.length > 0 ? suffix : '.md']
    const uris = await documentPicker.save(options)
    if (uris.length === 0) {
      return savedFile('')
    }
    const dest = uris[0] ?? ''
    if (dest.length === 0) {
      return savedFile('')
    }
    const opened = fileIo.openSync(dest, fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC)
    try {
      fileIo.writeSync(opened.fd, exactBuffer(bytes))
    } finally {
      fileIo.closeSync(opened)
    }
    return savedFile(dest)
  } catch (error) {
    const caught = error as Object
    if (isCancel(caught)) {
      return savedFile('')
    }
    throw caught instanceof Error ? caught : new Error('Unable to access the file')
  } finally {
    removeFile(path)
  }
}

const showSavedFile = async (args: CallArgs): Promise<void> => {
  const context = requireContext()
  if (args.url.length === 0) {
    throw new Error('Unable to access the file')
  }
  await context.startAbility({
    action: 'ohos.want.action.viewData',
    uri: args.url,
    flags: wantConstant.Flags.FLAG_AUTH_READ_URI_PERMISSION,
  })
}

const stageShare = (args: CallArgs): void => {
  const context = requireContext()
  const bytes = decodeBase64(args.data)
  const fileName = safeName(args.fileName, 'image.png')
  if (stagedSharePath.length > 0) {
    removeFile(stagedSharePath)
  }
  const path = cachePath(context, `share-${fileName}`)
  writeBytes(path, bytes)
  stagedSharePath = path
  stagedShareUri = fileUri.getUriFromPath(path)
}

const showShare = async (): Promise<void> => {
  const context = requireContext()
  if (stagedShareUri.length === 0) {
    throw new Error('Unable to access the file')
  }
  const shareData = new systemShare.SharedData({
    utd: uniformTypeDescriptor.UniformDataType.IMAGE,
    uri: stagedShareUri,
    title: 'Keepcape',
  })
  const controller = new systemShare.ShareController(shareData)
  try {
    await controller.show(context, {
      previewMode: systemShare.SharePreviewMode.DEFAULT,
      selectionMode: systemShare.SelectionMode.SINGLE,
    })
  } catch (error) {
    const caught = error as Object
    if (isCancel(caught)) {
      throw new Error('AbortError')
    }
    throw caught instanceof Error ? caught : new Error('Unable to share the file')
  }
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
    if (method === 'saveImage') {
      return saveImage(args)
    }
    if (method === 'saveDocument') {
      return saveDocument(args)
    }
    if (method === 'showFile') {
      await showSavedFile(args)
      return null
    }
    if (method === 'stageShare') {
      stageShare(args)
      return null
    }
    if (method === 'showShare') {
      await showShare()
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
