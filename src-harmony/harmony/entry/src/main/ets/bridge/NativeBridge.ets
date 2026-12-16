import { abilityAccessCtrl, common, Permissions, wantConstant } from '@kit.AbilityKit'
import { deviceInfo, pasteboard } from '@kit.BasicServicesKit'
import { image } from '@kit.ImageKit'
import { preferences, uniformTypeDescriptor } from '@kit.ArkData'
import { fileIo, fileUri, picker } from '@kit.CoreFileKit'
import { filePreview } from '@kit.PreviewKit'
import { photoAccessHelper } from '@kit.MediaLibraryKit'
import { systemShare } from '@kit.ShareKit'
import { util } from '@kit.ArkTS'
import { display, window } from '@kit.ArkUI'
import { AppWindowHost } from '../host/AppWindowHost'
import { markOpenFileReady, pickAndCopyFiles } from '../host/IncomingFile'
import { abortHarmonyHttp, HttpCallArgs, requestHarmonyHttp } from '../host/HarmonyHttp'
import { openSystemMail } from '../host/SystemMail'
import { openStoreReview } from '../host/StoreReview'
import { createIapPurchase, finishIapPurchase, queryIapProducts, queryIapPurchases } from '../host/HarmonyIap'
import { HarmonyTextToSpeech, readTtsArgs } from '../tts/HarmonyTextToSpeech'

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
  path: string = ''
  dest: string = ''
  offset: number = 0
  length: number = 0
  truncate: boolean = false
  httpMethod: string = ''
  headers: string = ''
  responseType: string = ''
  rangeStart: number = 0
  timeout: number = 0
  requestId: string = ''
  oauth: boolean = false
  suffixes: string = ''
  multiple: boolean = false
  productId: string = ''
  buyType: string = ''
  developerPayload: string = ''
  productsJson: string = ''
  purchaseToken: string = ''
  purchaseOrderId: string = ''
  includeId: boolean = false
}

class FsStat {
  exists: boolean = false
  size: number = 0
  directory: boolean = false
}

class FsData {
  data: string = ''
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

const readProfile = (includeId: boolean): DeviceProfile => {
  const profile = new DeviceProfile()
  profile.deviceType = deviceInfo.deviceType
  profile.osVersion = deviceInfo.osFullName
  profile.model = deviceInfo.productModel
  profile.brand = deviceInfo.brand
  profile.arch = deviceInfo.abiList
  profile.sdkApiVersion = deviceInfo.sdkApiVersion
  if (includeId) {
    profile.id = readDeviceId()
  }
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

const httpCallFrom = (args: CallArgs): HttpCallArgs => {
  const input = new HttpCallArgs()
  input.url = args.url ?? ''
  input.data = args.data ?? ''
  input.httpMethod = args.httpMethod ?? ''
  input.headers = args.headers ?? ''
  input.responseType = args.responseType ?? ''
  input.rangeStart = args.rangeStart ?? 0
  input.timeout = args.timeout ?? 0
  input.requestId = args.requestId ?? ''
  return input
}

const openOauth = (args: CallArgs): void => {
  const url = args.url ?? ''
  if (url.length === 0 || !AppWindowHost.oauthPage.bound) {
    throw new Error('Unable to open authorization')
  }
  AppWindowHost.oauthPage.open(url, args.oauth === true)
}

const openMail = async (args: CallArgs): Promise<void> => {
  await openSystemMail(args.url ?? '')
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

const FS_CHUNK_BYTES = 2 * 1024 * 1024

const numberArg = (value: number): number => {
  if (!(value >= 0)) {
    return 0
  }
  return Math.floor(value)
}

const filesRoot = (context: common.UIAbilityContext): string => {
  return context.filesDir.replace(/\\/g, '/').replace(/\/+$/, '')
}

const confineFilesPath = (context: common.UIAbilityContext, raw: string): string => {
  const normalized = raw.trim().replace(/\\/g, '/')
  if (normalized.length === 0 || normalized.includes('..')) {
    throw new Error('Unable to access the file')
  }
  const root = filesRoot(context)
  if (normalized !== root && !normalized.startsWith(`${root}/`)) {
    throw new Error('Unable to access the file')
  }
  return normalized
}

const encodeBase64 = (bytes: Uint8Array): string => {
  if (bytes.byteLength === 0) {
    return ''
  }
  const helper = new util.Base64Helper()
  return helper.encodeToStringSync(bytes)
}

const parentPath = (path: string): string => {
  const slash = path.lastIndexOf('/')
  if (slash <= 0) {
    return ''
  }
  return path.substring(0, slash)
}

const ensureDirectory = (path: string): void => {
  if (path.length === 0) {
    return
  }
  try {
    const stat = fileIo.statSync(path)
    if (stat.isDirectory()) {
      return
    }
  } catch (_error) {
  }
  fileIo.mkdirSync(path, true)
}

const readStat = (path: string): fileIo.Stat | null => {
  try {
    return fileIo.statSync(path)
  } catch (_error) {
    return null
  }
}

const acceptedName = (name: string): boolean => {
  return name.length > 0 && name !== '.' && name !== '..' && !name.includes('..') && !name.includes('/')
}

const removeTree = (path: string): void => {
  const stat = readStat(path)
  if (stat == null) {
    return
  }
  if (!stat.isDirectory()) {
    fileIo.unlinkSync(path)
    return
  }
  const names = fileIo.listFileSync(path)
  for (let index = 0; index < names.length; index++) {
    const name = names[index]
    if (!acceptedName(name)) {
      continue
    }
    removeTree(`${path}/${name}`)
  }
  fileIo.rmdirSync(path)
}

const directoryBytes = (path: string): number => {
  const stat = readStat(path)
  if (stat == null) {
    return 0
  }
  if (!stat.isDirectory()) {
    return stat.size
  }
  let total = 0
  const names = fileIo.listFileSync(path)
  for (let index = 0; index < names.length; index++) {
    const name = names[index]
    if (!acceptedName(name)) {
      continue
    }
    total += directoryBytes(`${path}/${name}`)
  }
  return total
}

const copyRead = (buffer: ArrayBuffer, count: number): Uint8Array => {
  const source = new Uint8Array(buffer)
  const copy = new Uint8Array(count)
  copy.set(source.subarray(0, count))
  return copy
}

const cacheDirectory = (): string => {
  const directory = `${filesRoot(requireContext())}/keepcape/cache`
  ensureDirectory(directory)
  return `${directory}/`
}

const libraryDirectory = (): string => {
  const directory = `${filesRoot(requireContext())}/keepcape/books`
  ensureDirectory(directory)
  return `${directory}/`
}

const fsStat = (args: CallArgs): FsStat => {
  const result = new FsStat()
  const stat = readStat(confineFilesPath(requireContext(), args.path))
  if (stat == null) {
    return result
  }
  result.exists = true
  result.size = stat.size
  result.directory = stat.isDirectory()
  return result
}

const fsRead = (args: CallArgs): FsData => {
  const result = new FsData()
  const path = confineFilesPath(requireContext(), args.path)
  const offset = numberArg(args.offset)
  let length = numberArg(args.length)
  if (length <= 0) {
    return result
  }
  if (length > FS_CHUNK_BYTES) {
    length = FS_CHUNK_BYTES
  }
  const stat = readStat(path)
  if (stat == null || stat.isDirectory() || offset >= stat.size) {
    return result
  }
  const remaining = stat.size - offset
  const toRead = length < remaining ? length : remaining
  const buffer = new ArrayBuffer(toRead)
  const opened = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY)
  try {
    if (offset > 0) {
      fileIo.lseek(opened.fd, offset, fileIo.WhenceType.SEEK_SET)
    }
    const read = fileIo.readSync(opened.fd, buffer, { length: toRead })
    if (read <= 0) {
      return result
    }
    const count = read < toRead ? read : toRead
    result.data = encodeBase64(copyRead(buffer, count))
    return result
  } finally {
    fileIo.closeSync(opened)
  }
}

const fsWrite = (args: CallArgs): void => {
  const path = confineFilesPath(requireContext(), args.path)
  const offset = numberArg(args.offset)
  const truncate = args.truncate === true && offset === 0
  ensureDirectory(parentPath(path))
  const mode = truncate
    ? fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC
    : fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE
  const opened = fileIo.openSync(path, mode)
  try {
    const payload = typeof args.data === 'string' ? args.data : ''
    if (payload.length === 0) {
      return
    }
    const bytes = decodeBase64(payload)
    if (bytes.byteLength === 0 || bytes.byteLength > FS_CHUNK_BYTES) {
      throw new Error('Unable to access the file')
    }
    if (offset > 0) {
      fileIo.lseek(opened.fd, offset, fileIo.WhenceType.SEEK_SET)
    }
    fileIo.writeSync(opened.fd, exactBuffer(bytes), { length: bytes.byteLength })
  } finally {
    fileIo.closeSync(opened)
  }
}

const fsRemove = (args: CallArgs): void => {
  const path = confineFilesPath(requireContext(), args.path)
  const stat = readStat(path)
  if (stat == null || stat.isDirectory()) {
    return
  }
  fileIo.unlinkSync(path)
}

const fsRemoveDir = (args: CallArgs): void => {
  removeTree(confineFilesPath(requireContext(), args.path))
}

const fsMkdir = (args: CallArgs): string => {
  const path = confineFilesPath(requireContext(), args.path)
  ensureDirectory(path)
  return path
}

const fsRename = (args: CallArgs): boolean => {
  const context = requireContext()
  const source = confineFilesPath(context, args.path)
  const dest = confineFilesPath(context, args.dest)
  if (source === dest) {
    return readStat(source) != null
  }
  if (readStat(source) == null) {
    return false
  }
  ensureDirectory(parentPath(dest))
  if (readStat(dest) != null) {
    removeTree(dest)
  }
  fileIo.renameSync(source, dest)
  return true
}

const fsDirectorySize = (args: CallArgs): number => {
  return directoryBytes(confineFilesPath(requireContext(), args.path))
}

let stagedSharePath: string = ''
let stagedShareUri: string = ''

const GALLERY_WRITE: Permissions = 'ohos.permission.WRITE_IMAGEVIDEO'
let galleryWritePrompted: boolean = false

const isPermissionDenied = (error: Object): boolean => {
  const coded = error as ErrorWithCode
  return coded.code === 201
}

const ensureGalleryWrite = async (context: common.UIAbilityContext): Promise<boolean> => {
  const atManager = abilityAccessCtrl.createAtManager()
  try {
    const status = await atManager.checkAccessToken(context.applicationInfo.accessTokenId, GALLERY_WRITE)
    if (status === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED) {
      return true
    }
  } catch (error) {
    return false
  }
  if (galleryWritePrompted) {
    return false
  }
  galleryWritePrompted = true
  try {
    const permissions: Array<Permissions> = [GALLERY_WRITE]
    const result = await atManager.requestPermissionsFromUser(context, permissions)
    if (result.authResults.length === 0) {
      return false
    }
    const granted = result.authResults[0] as abilityAccessCtrl.GrantStatus
    return granted === abilityAccessCtrl.GrantStatus.PERMISSION_GRANTED
  } catch (error) {
    return false
  }
}

const writeGalleryUri = (uri: string, bytes: Uint8Array): void => {
  const opened = fileIo.openSync(uri, fileIo.OpenMode.WRITE_ONLY)
  try {
    fileIo.writeSync(opened.fd, exactBuffer(bytes))
  } finally {
    fileIo.closeSync(opened)
  }
}

const saveGrantedImage = async (
  context: common.UIAbilityContext,
  bytes: Uint8Array,
  fileName: string,
  mimeType: string,
): Promise<SavedFile> => {
  const helper = photoAccessHelper.getPhotoAccessHelper(context)
  const options: photoAccessHelper.CreateOptions = {
    title: galleryTitle(fileName),
  }
  const uri = await helper.createAsset(photoAccessHelper.PhotoType.IMAGE, galleryExtension(fileName, mimeType), options)
  writeGalleryUri(uri, bytes)
  return savedFile(uri)
}

const saveImageByDialog = async (
  context: common.UIAbilityContext,
  bytes: Uint8Array,
  fileName: string,
  mimeType: string,
): Promise<SavedFile> => {
  const path = cachePath(context, fileName)
  writeBytes(path, bytes)
  try {
    const helper = photoAccessHelper.getPhotoAccessHelper(context)
    const config: photoAccessHelper.PhotoCreationConfig = {
      title: galleryTitle(fileName),
      fileNameExtension: galleryExtension(fileName, mimeType),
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
    writeGalleryUri(uri, bytes)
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

const saveImage = async (args: CallArgs): Promise<SavedFile> => {
  const context = requireContext()
  const bytes = decodeBase64(args.data)
  const fileName = safeName(args.fileName, 'image.png')
  if (await ensureGalleryWrite(context)) {
    try {
      return await saveGrantedImage(context, bytes, fileName, args.mimeType)
    } catch (error) {
      const caught = error as Object
      if (!isPermissionDenied(caught)) {
        throw caught instanceof Error ? caught : new Error('Unable to access the file')
      }
    }
  }
  return saveImageByDialog(context, bytes, fileName, args.mimeType)
}

const copyImage = async (args: CallArgs): Promise<void> => {
  const bytes = decodeBase64(args.data)
  if (bytes.byteLength === 0) {
    throw new Error('Unable to encode image for clipboard')
  }
  const source = image.createImageSource(exactBuffer(bytes))
  let pixelMap: image.PixelMap | null = null
  try {
    pixelMap = await source.createPixelMap()
    const data = pasteboard.createData(pasteboard.MIMETYPE_PIXELMAP, pixelMap)
    await pasteboard.getSystemPasteboard().setData(data)
  } finally {
    if (pixelMap) {
      await pixelMap.release()
    }
    await source.release()
  }
}

const numberedName = (fileName: string, index: number): string => {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0) {
    return `${fileName} (${index})`
  }
  return `${fileName.substring(0, dot)} (${index})${fileName.substring(dot)}`
}

const uniqueChild = (directory: string, fileName: string): string => {
  const first = `${directory}/${fileName}`
  if (readStat(first) == null) {
    return first
  }
  for (let index = 2; index < 1000; index++) {
    const candidate = `${directory}/${numberedName(fileName, index)}`
    if (readStat(candidate) == null) {
      return candidate
    }
  }
  throw new Error('Unable to access the file')
}

const saveAppDocument = (args: CallArgs): SavedFile => {
  const directory = `${filesRoot(requireContext())}/exports`
  ensureDirectory(directory)
  const fileName = safeName(args.fileName, 'export.md')
  const path = uniqueChild(directory, fileName)
  writeBytes(path, decodeBase64(args.data))
  return savedFile(path)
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

const previewSavedFile = async (args: CallArgs): Promise<void> => {
  const context = requireContext()
  const path = confineFilesPath(context, args.url)
  const slash = path.lastIndexOf('/')
  const title = slash >= 0 ? path.substring(slash + 1) : path
  const extension = extensionOf(path)
  const mimeType = extension === '.png' || extension === '.jpg' || extension === '.jpeg' || extension === '.gif' ||
    extension === '.webp' || extension === '.bmp'
    ? `image/${extension === '.jpg' ? 'jpeg' : extension.substring(1)}`
    : 'text/plain'
  await filePreview.openPreview(context, {
    title,
    uri: fileUri.getUriFromPath(path),
    mimeType: args.mimeType.length > 0 ? args.mimeType : mimeType,
  })
}

const showSavedFile = async (args: CallArgs): Promise<void> => {
  const context = requireContext()
  if (args.url.length === 0) {
    throw new Error('Unable to access the file')
  }
  const normalized = args.url.trim().replace(/\\/g, '/')
  const root = filesRoot(context)
  if (normalized === root || normalized.startsWith(`${root}/`)) {
    await previewSavedFile(args)
    return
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
      return readProfile(args.includeId === true)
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
    if (method === 'copyImage') {
      await copyImage(args)
      return null
    }
    if (method === 'watchOpenFile') {
      markOpenFileReady()
      return null
    }
    if (method === 'pickFiles') {
      return pickAndCopyFiles(args.suffixes, args.multiple)
    }
    if (method === 'saveDocument') {
      return saveDocument(args)
    }
    if (method === 'saveAppDocument') {
      return saveAppDocument(args)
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
    if (method === 'getCacheDirectory') {
      return cacheDirectory()
    }
    if (method === 'getLibraryDirectory') {
      return libraryDirectory()
    }
    if (method === 'fsStat') {
      return fsStat(args)
    }
    if (method === 'fsRead') {
      return fsRead(args)
    }
    if (method === 'fsWrite') {
      fsWrite(args)
      return null
    }
    if (method === 'fsMkdir') {
      return fsMkdir(args)
    }
    if (method === 'fsRemove') {
      fsRemove(args)
      return null
    }
    if (method === 'fsRemoveDir') {
      fsRemoveDir(args)
      return null
    }
    if (method === 'fsRename') {
      return fsRename(args)
    }
    if (method === 'fsDirectorySize') {
      return fsDirectorySize(args)
    }
    if (method === 'queryIapProducts') {
      return queryIapProducts(requireContext(), args.productsJson ?? '')
    }
    if (method === 'createIapPurchase') {
      return createIapPurchase(
        requireContext(),
        args.productId ?? '',
        args.buyType ?? '',
        args.developerPayload ?? '',
      )
    }
    if (method === 'finishIapPurchase') {
      await finishIapPurchase(
        requireContext(),
        args.buyType ?? '',
        args.purchaseToken ?? '',
        args.purchaseOrderId ?? '',
      )
      return null
    }
    if (method === 'queryIapPurchases') {
      return queryIapPurchases(requireContext())
    }
    if (method === 'openOauth') {
      openOauth(args)
      return null
    }
    if (method === 'openMail') {
      await openMail(args)
      return null
    }
    if (method === 'openStoreReview') {
      await openStoreReview()
      return null
    }
    if (method === 'closeOauth') {
      AppWindowHost.oauthPage.close()
      return null
    }
    if (method === 'httpAbort') {
      abortHarmonyHttp(args.requestId ?? '')
      return null
    }
    if (method === 'httpRequest') {
      const rawPath = args.path ?? ''
      const stored = rawPath.trim().length > 0 ? confineFilesPath(requireContext(), rawPath) : ''
      return requestHarmonyHttp(httpCallFrom(args), stored)
    }
    if (method.startsWith('tts')) {
      return this.runTts(method, args)
    }
    throw new Error(`Unknown Harmony method: ${method}`)
  }

  private async runTts(method: string, args: CallArgs): Promise<Object | null> {
    const tts = HarmonyTextToSpeech.shared()
    const input = readTtsArgs(args as Object)
    if (method === 'ttsProviderInitialize') {
      return tts.initialize(input)
    }
    if (method === 'ttsGetVoices') {
      return tts.getVoices()
    }
    if (method === 'ttsChangeProviderOptions') {
      tts.changeOptions(input)
      return null
    }
    if (method === 'ttsSetSettings') {
      await tts.setSettings(input)
      return null
    }
    if (method === 'ttsPlayerSetMetaData') {
      await tts.setMetadata(input)
      return null
    }
    if (method === 'ttsPlayerStartPlay') {
      await tts.startPlay(input)
      return null
    }
    if (method === 'ttsPlayerAction') {
      await tts.action(input.action)
      return null
    }
    if (method === 'ttsPlayerGetState') {
      return tts.getState()
    }
    if (method === 'ttsSynthesizeClip') {
      return tts.synthesizeClip(input)
    }
    if (method === 'ttsDispose' || method === 'ttsProviderDispose' || method === 'ttsPlayerDispose') {
      if (method === 'ttsDispose') {
        await tts.dispose()
      }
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
