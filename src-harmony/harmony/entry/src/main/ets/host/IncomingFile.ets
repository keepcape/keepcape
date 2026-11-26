import { common, Want } from '@kit.AbilityKit'
import { fileIo, picker } from '@kit.CoreFileKit'
import { AppWindowHost } from './AppWindowHost'

export class OpenedFile {
  uri: string = ''
  name: string = ''
}

export class PickedFiles {
  files: OpenedFile[] = []
}

const BOOK_EXTENSIONS: string[] = [
  '.epub',
  '.pdf',
  '.txt',
  '.html',
  '.xhtml',
  '.htm',
  '.xml',
  '.mobi',
  '.azw3',
  '.fb2',
]

const DUPLICATE_WINDOW_MS = 3000
const COPY_CHUNK_BYTES = 1024 * 1024

let openFileReady: boolean = false
const pendingOpenFiles: OpenedFile[] = []
let lastSourceUri: string = ''
let lastSourceAt: number = 0

const filesRoot = (context: common.UIAbilityContext): string => {
  return context.filesDir.replace(/\\/g, '/').replace(/\/+$/, '')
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

const extensionOf = (fileName: string): string => {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0 || dot === fileName.length - 1) {
    return ''
  }
  return fileName.substring(dot).toLowerCase()
}

const isBookExtension = (extension: string): boolean => {
  return BOOK_EXTENSIONS.indexOf(extension) >= 0
}

const mimeExtension = (mime: string): string => {
  const value = mime.trim().toLowerCase()
  if (value.length === 0) {
    return ''
  }
  if (value === 'general.epub' || value.includes('epub')) {
    return '.epub'
  }
  if (value === 'com.adobe.pdf' || value.includes('pdf')) {
    return '.pdf'
  }
  if (value === 'com.amazon.mobi' || value.includes('mobi') || value.includes('mobipocket')) {
    return '.mobi'
  }
  if (value === 'com.amazon.azw3' || value.includes('azw3') || value.includes('amazon')) {
    return '.azw3'
  }
  if (value === 'com.keepcape.reader.fb2' || value.includes('fictionbook') || value.includes('fb2')) {
    return '.fb2'
  }
  if (value.includes('xhtml')) {
    return '.xhtml'
  }
  if (value.includes('html')) {
    return '.html'
  }
  if (value.includes('xml')) {
    return '.xml'
  }
  if (value === 'general.plain-text' || value.includes('plain-text') || value.includes('text/plain')) {
    return '.txt'
  }
  return ''
}

const safeFileName = (fileName: string, fallback: string): string => {
  const cleaned = fileName.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
  const slash = Math.max(cleaned.lastIndexOf('/'), cleaned.lastIndexOf('\\'))
  const name = slash >= 0 ? cleaned.substring(slash + 1) : cleaned
  return name.length > 0 ? name : fallback
}

const nameFromUri = (uri: string): string => {
  const noQuery = uri.split('?')[0]
  const noHash = noQuery.split('#')[0]
  const slash = Math.max(noHash.lastIndexOf('/'), noHash.lastIndexOf('\\'))
  const raw = slash >= 0 ? noHash.substring(slash + 1) : noHash
  let decoded = raw
  try {
    decoded = decodeURIComponent(raw)
  } catch (_error) {
  }
  return safeFileName(decoded, '')
}

const readUris = (want: Want): string[] => {
  const uris: string[] = []
  const direct = want.uri
  if (direct != undefined && direct.length > 0) {
    uris.push(direct)
  }
  const parameters = want.parameters
  if (parameters == undefined) {
    return uris
  }
  const raw = parameters['ability.params.stream']
  if (!(raw instanceof Array)) {
    return uris
  }
  const list = raw as Array<Object>
  for (let index = 0; index < list.length; index++) {
    const item = list[index]
    if (typeof item !== 'string' || item.length === 0 || uris.indexOf(item) >= 0) {
      continue
    }
    uris.push(item)
  }
  return uris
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

const readStat = (path: string): fileIo.Stat | null => {
  try {
    return fileIo.statSync(path)
  } catch (_error) {
    return null
  }
}

const booksDirectory = (context: common.UIAbilityContext): string => {
  const directory = `${filesRoot(context)}/cache/resource/books`
  ensureDirectory(directory)
  return directory
}

const numberedName = (fileName: string, index: number): string => {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0) {
    return `${fileName} (${index})`
  }
  return `${fileName.substring(0, dot)} (${index})${fileName.substring(dot)}`
}

const uniqueStoredPath = (directory: string, fileName: string): string => {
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

const fileNameOf = (path: string): string => {
  const slash = path.lastIndexOf('/')
  return slash >= 0 ? path.substring(slash + 1) : path
}

/** Copies a granted URI into a sandbox path. Bytes stay on the native side. */
const copyUriToPath = (uri: string, stored: string): void => {
  const source = fileIo.openSync(uri, fileIo.OpenMode.READ_ONLY)
  try {
    const target = fileIo.openSync(
      stored,
      fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC,
    )
    try {
      let written = 0
      while (true) {
        const buffer = new ArrayBuffer(COPY_CHUNK_BYTES)
        const read = fileIo.readSync(source.fd, buffer, { length: COPY_CHUNK_BYTES })
        if (read <= 0) {
          break
        }
        const count = read < COPY_CHUNK_BYTES ? read : COPY_CHUNK_BYTES
        fileIo.writeSync(target.fd, buffer, { length: count })
        written += count
        if (read < COPY_CHUNK_BYTES) {
          break
        }
      }
      if (written <= 0) {
        throw new Error('Unable to access the file')
      }
    } finally {
      fileIo.closeSync(target)
    }
  } catch (error) {
    removeFile(stored)
    throw error instanceof Error ? error : new Error('Unable to access the file')
  } finally {
    fileIo.closeSync(source)
  }
}

const copyIntoBooks = (context: common.UIAbilityContext, uri: string, displayName: string): string => {
  const extension = extensionOf(displayName)
  const stored = `${booksDirectory(context)}/incoming-${Date.now()}-${Math.floor(Math.random() * 100000)}${extension}`
  copyUriToPath(uri, stored)
  return stored
}

const copyNamedIntoBooks = (context: common.UIAbilityContext, uri: string, displayName: string): OpenedFile => {
  const stored = uniqueStoredPath(booksDirectory(context), safeFileName(displayName, 'book'))
  copyUriToPath(uri, stored)
  const opened = new OpenedFile()
  opened.uri = stored
  opened.name = fileNameOf(stored)
  return opened
}

const pickerSuffixes = (raw: string): string[] => {
  const filters: string[] = []
  const parts = raw.split(',')
  for (let index = 0; index < parts.length; index++) {
    const value = parts[index].trim().toLowerCase()
    if (value.length === 0 || filters.indexOf(value.startsWith('.') ? value : `.${value}`) >= 0) {
      continue
    }
    filters.push(value.startsWith('.') ? value : `.${value}`)
  }
  return filters
}

class ErrorWithCode extends Error {
  code: number = 0
}

const isPickerCancel = (error: Object): boolean => {
  const coded = error as ErrorWithCode
  if (coded.code === 1008702001 || coded.code === 1008700003 || coded.code === 13900042) {
    return true
  }
  const message = error instanceof Error ? error.message : ''
  return /abort|cancel|refus/i.test(message)
}

/** System picker, then a native copy into the books directory. Cancel yields an empty list. */
export const pickAndCopyFiles = async (suffixes: string, multiple: boolean): Promise<PickedFiles> => {
  const result = new PickedFiles()
  const context = AppWindowHost.abilityContext
  if (context == undefined) {
    throw new Error('Unable to access the file')
  }
  const documentPicker = new picker.DocumentViewPicker(context)
  const options = new picker.DocumentSelectOptions()
  options.maxSelectNumber = multiple ? 100 : 1
  const filters = pickerSuffixes(suffixes)
  if (filters.length > 0) {
    options.fileSuffixFilters = filters
  }
  let uris: Array<string> = []
  try {
    uris = await documentPicker.select(options)
  } catch (error) {
    const caught = error as Object
    if (isPickerCancel(caught)) {
      return result
    }
    throw error instanceof Error ? error : new Error('Unable to access the file')
  }
  const copied: OpenedFile[] = []
  try {
    for (let index = 0; index < uris.length; index++) {
      const uri = uris[index]
      if (uri.length === 0) {
        continue
      }
      const fromUri = nameFromUri(uri)
      const extension = extensionOf(fromUri)
      const displayName = fromUri.length > 0 ? fromUri : `book${extension}`
      copied.push(copyNamedIntoBooks(context, uri, displayName))
    }
  } catch (error) {
    for (let index = 0; index < copied.length; index++) {
      removeFile(copied[index].uri)
    }
    throw error instanceof Error ? error : new Error('Unable to access the file')
  }
  result.files = copied
  return result
}

const enqueue = (file: OpenedFile): void => {
  pendingOpenFiles.push(file)
  flushOpenFiles()
}

export const flushOpenFiles = (): void => {
  if (!openFileReady || !AppWindowHost.attached || AppWindowHost.controller == undefined) {
    return
  }
  const waiting = pendingOpenFiles.splice(0, pendingOpenFiles.length)
  for (let index = 0; index < waiting.length; index++) {
    AppWindowHost.emit('openFile', waiting[index])
  }
}

export const markOpenFileReady = (): void => {
  openFileReady = true
  flushOpenFiles()
}

/** Copies a view/share Want into the app books directory. Permission on the source URI does not last. */
export const acceptIncomingWant = (want: Want): void => {
  const context = AppWindowHost.abilityContext
  if (context == undefined) {
    return
  }
  const mime = want.type ?? ''
  const uris = readUris(want)
  for (let index = 0; index < uris.length; index++) {
    const uri = uris[index]
    const now = Date.now()
    if (uri === lastSourceUri && now - lastSourceAt < DUPLICATE_WINDOW_MS) {
      continue
    }
    const fromUri = nameFromUri(uri)
    let extension = extensionOf(fromUri)
    if (!isBookExtension(extension)) {
      extension = mimeExtension(mime)
    }
    if (!isBookExtension(extension)) {
      continue
    }
    const displayName = isBookExtension(extensionOf(fromUri))
      ? fromUri
      : `${fromUri.length > 0 ? fromUri : 'book'}${extension}`
    try {
      const stored = copyIntoBooks(context, uri, displayName)
      const opened = new OpenedFile()
      opened.uri = stored
      opened.name = safeFileName(displayName, `book${extension}`)
      lastSourceUri = uri
      lastSourceAt = now
      enqueue(opened)
    } catch (_error) {
    }
  }
}
