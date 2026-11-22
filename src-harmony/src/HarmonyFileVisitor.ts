import { convertArrayBufferToBase64 } from '@foxycape/core/kernal/common/buffer'
import { formatSaveFileName } from '@foxycape/core/kernal/common/path'
import { placeInCache } from '@/reader/remoteCachePath'
import type { FileHandle, SaveFileOptions } from '@/fileVisitor'
import { sanitizeFileName } from '@/fileVisitor/sanitizeFileName'
import { WebFileVisitor } from '@/fileVisitor'
import { callHarmony } from './HarmonyBridge'

const IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp']

type SavedUri = {
  uri?: string
}

const extensionOf = (fileName: string) => {
  const dot = fileName.lastIndexOf('.')
  if (dot <= 0) {
    return ''
  }
  return fileName.slice(dot).toLowerCase()
}

const isImageName = (fileName: string) => IMAGE_EXTENSIONS.includes(extensionOf(fileName))

const savedUri = (result: unknown) => {
  if (!result || typeof result !== 'object' || !('uri' in result)) {
    return ''
  }
  const uri = (result as SavedUri).uri
  return typeof uri === 'string' ? uri : ''
}

const asShareError = (error: unknown) => {
  const message = error instanceof Error ? error.message : ''
  if (/abort|cancel|refus/i.test(message)) {
    return new DOMException(message || 'Share cancelled', 'AbortError')
  }
  return error instanceof Error ? error : new Error('Harmony call failed')
}

const openStagedShare = (): Promise<void> => {
  const pending = callHarmony('showShare')
  return pending.then(
    () => undefined,
    (error: unknown) => {
      throw asShareError(error)
    },
  )
}

const filePayload = async (data: Blob, fileName: string, mimeType: string) => {
  const encoded = await convertArrayBufferToBase64(await data.arrayBuffer(), false, {
    type: data.type || undefined,
  })
  if (!encoded) {
    return undefined
  }
  return {
    data: encoded,
    fileName,
    mimeType,
  }
}

const normalizeOpfsPath = (path: string) => path.trim().replace(/^\/+|\/+$/g, '')

const readOpfsFile = async (path: string): Promise<File> => {
  const root = await navigator.storage.getDirectory()
  const parts = normalizeOpfsPath(path).split('/').filter((part) => part)
  if (parts.length === 0) {
    throw new Error('Invalid file path')
  }
  let current = root
  for (let index = 0; index < parts.length - 1; index += 1) {
    current = await current.getDirectoryHandle(parts[index])
  }
  const handle = await current.getFileHandle(parts[parts.length - 1])
  return handle.getFile()
}

/**
 * Reads OPFS on the main thread so the returned Blob stays backed by the file.
 * Pictures go to the system gallery, exported documents go through the system save
 * dialog, and image shares open the system share panel.
 */
export class HarmonyFileVisitor extends WebFileVisitor {
  private stagedShare: Blob | undefined

  override async readFile(file: FileHandle): Promise<Blob> {
    if (typeof file === 'string' && typeof navigator.storage?.getDirectory === 'function') {
      try {
        const cacheDir = (await this.getCacheDirectory())?.trim() ?? ''
        return await readOpfsFile(placeInCache(cacheDir, file))
      } catch {
        // IndexedDB handles and missing files stay on the shared visitor.
      }
    }
    return super.readFile(file)
  }

  async readFileChunk(file: string, offset: number, fileLength: number): Promise<Uint8Array> {
    if (!file || fileLength <= 0 || offset < 0) {
      return new Uint8Array(0)
    }
    const blob = await this.readFile(file)
    if (!blob.size || offset >= blob.size) {
      return new Uint8Array(0)
    }
    return new Uint8Array(await blob.slice(offset, offset + fileLength).arrayBuffer())
  }

  override async saveFile(
    data: Blob | FileSystemFileHandle,
    fileName: string,
    options?: SaveFileOptions,
  ): Promise<string> {
    if (options?.opfs) {
      return super.saveFile(data, fileName, options)
    }
    const blob = data instanceof Blob ? data : await data.getFile()
    const saveName = sanitizeFileName(formatSaveFileName(fileName, options?.allowAppendRandomSuffix))
    if (isImageName(saveName)) {
      const payload = await filePayload(blob, saveName, blob.type || 'image/png')
      if (!payload) {
        return ''
      }
      return savedUri(await callHarmony<SavedUri>('saveImage', payload))
    }
    if (options?.externalStorage) {
      const payload = await filePayload(blob, saveName, blob.type || 'application/octet-stream')
      if (!payload) {
        return ''
      }
      return savedUri(await callHarmony<SavedUri>('saveDocument', payload))
    }
    return super.saveFile(data, fileName, options)
  }

  showFile = async (url: string) => {
    if (!url) {
      return
    }
    await callHarmony('showFile', { url })
  }

  prepareShare = async (data: Blob, fileName: string) => {
    const saveName = sanitizeFileName(fileName) || 'image.png'
    const payload = await filePayload(data, saveName, data.type || 'image/png')
    if (!payload) {
      throw new Error('Unable to access the file')
    }
    await callHarmony('stageShare', payload)
    this.stagedShare = data
  }

  override share = (data: Blob, fileName: string): Promise<void> => {
    if (this.stagedShare === data) {
      return openStagedShare()
    }
    return this.prepareShare(data, fileName).then(() => openStagedShare())
  }
}
