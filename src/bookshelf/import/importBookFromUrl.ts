import { getExtension, getFileName, getFileNameWithoutExtension } from '@foxycape/core/kernal/common/path'
import { getUuid } from '@foxycape/core/kernal/common/uuid'
import { FileUrlParserOptions } from '@foxycape/core/kernal/services/fileUrlParser/IFileUrlParser'
import type { IDevice } from '@foxycape/core/kernal'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { BOOKS_CACHE_DIR } from '@/reader/booksCache'
import type { FileHandle, IFileVisitor } from '@/fileVisitor'
import type { IFileImporter } from '@/resource'
import type { Resource } from '../types'
import { nativeNetdiskOptions } from './nativeNetdisk'

export type UrlBookPorts = {
  device: Pick<IDevice, 'getHostType'>
  fileVisitor: Pick<IFileVisitor, 'downloadFile' | 'deleteFile' | 'exists'>
  httpClient: Pick<IHttpClient, 'get'>
  fileImporter?: Pick<IFileImporter, 'importFile'>
}

export type DownloadedUrlBook = {
  handle: FileHandle
  fileName: string
  /** Private cache path. Empty when the book is only an in-memory file. */
  cachePath: string
}

export type DownloadUrlBookResult =
  | ({ ok: true } & DownloadedUrlBook)
  | { ok: false; reason: 'invalid' | 'unavailable' | 'download' | 'aborted' }

const normalizeExtension = (extension: string) => {
  const value = extension.trim().toLowerCase()
  if (!value) {
    return ''
  }
  return value.startsWith('.') ? value : `.${value}`
}

/** Supported suffix on the link. Empty when the link has none, or it is not a shelf format. */
export const supportedUrlExtension = (url: string, extensions: readonly string[]) => {
  const extension = getExtension(url.trim(), true)
  if (!extension) {
    return ''
  }
  const normalized = extension.toLowerCase()
  return extensions.some((item) => item.toLowerCase() === normalized) ? normalized : ''
}

/** A non-empty link whose own suffix cannot be used must be chosen by the user. */
export const urlBookNeedsExtension = (url: string, extensions: readonly string[]) => {
  const value = url.trim()
  if (!value) {
    return false
  }
  return supportedUrlExtension(value, extensions) === ''
}

export const parseBookUrl = (raw: string) => {
  const value = raw.trim()
  if (!value) {
    return undefined
  }
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return undefined
    }
    return url.toString()
  } catch {
    return undefined
  }
}

/** Shelf file name: the link's file name, plus the suffix that will actually be imported. */
export const bookFileName = (url: string, extension: string) => {
  const suffix = normalizeExtension(extension)
  const detected = getExtension(url, true)
  const raw = (detected ? getFileNameWithoutExtension(url) : getFileName(url)).trim()
  const stem = raw.replace(/[\\/]/g, '')
  const name = stem && stem !== '.' ? stem : 'book'
  if (suffix && name.toLowerCase().endsWith(suffix)) {
    return name
  }
  return suffix ? `${name}${suffix}` : name
}

const isAbortError = (error: unknown) => error instanceof Error && error.name === 'AbortError'

const asBlob = (data: unknown) => {
  if (data instanceof Blob) {
    return data.size > 0 ? data : undefined
  }
  if (data instanceof ArrayBuffer && data.byteLength > 0) {
    return new Blob([data])
  }
  return undefined
}

export const downloadUrlBook = async (
  rawUrl: string,
  extension: string,
  abortController?: AbortController,
  ports?: UrlBookPorts,
): Promise<DownloadUrlBookResult> => {
  const url = parseBookUrl(rawUrl)
  const suffix = normalizeExtension(extension)
  if (!url || !suffix) {
    return { ok: false, reason: 'invalid' }
  }
  if (abortController?.signal.aborted) {
    return { ok: false, reason: 'aborted' }
  }
  if (!ports) {
    return { ok: false, reason: 'unavailable' }
  }
  const fileName = bookFileName(url, suffix)
  const target = `${BOOKS_CACHE_DIR}/${getUuid(true)}${suffix}`
  const options = Object.assign(new FileUrlParserOptions(), nativeNetdiskOptions(ports.device), {
    ...(abortController ? { abortController } : {}),
  })
  try {
    const saved = await ports.fileVisitor.downloadFile(url, target, options)
    if (abortController?.signal.aborted) {
      if (saved.filePath && saved.filePath !== url) {
        await ports.fileVisitor.deleteFile(saved.filePath).catch(() => undefined)
      }
      return { ok: false, reason: 'aborted' }
    }
    if (!saved.filePath || saved.filePath === url) {
      const data = asBlob(
        await ports.httpClient.get(url, {
          responseType: 'blob',
          timeout: 600000,
          requireCORSProxy: options.requireCORSProxy,
          abortController,
        }),
      )
      if (abortController?.signal.aborted) {
        return { ok: false, reason: 'aborted' }
      }
      if (!data) {
        return { ok: false, reason: 'download' }
      }
      return { ok: true, handle: new File([data], fileName), fileName, cachePath: '' }
    }
    return { ok: true, handle: saved.filePath, fileName, cachePath: saved.filePath }
  } catch (error) {
    if (isAbortError(error) || abortController?.signal.aborted) {
      await ports.fileVisitor.deleteFile(target).catch(() => undefined)
      await ports.fileVisitor.deleteFile(`${target}.part`).catch(() => undefined)
      return { ok: false, reason: 'aborted' }
    }
    return { ok: false, reason: 'download' }
  }
}

/** Download the original link again when its cached file is gone. */
export const restoreDownloadedUrlBook = async (resource: Resource, ports?: UrlBookPorts) => {
  const sourceUrl = resource.sourceUrl?.trim()
  if (!sourceUrl || typeof resource.handle !== 'string' || !ports) {
    return resource
  }
  const visitor = ports.fileVisitor
  if (await visitor.exists(resource.handle).catch(() => false)) {
    return resource
  }
  const extension = resource.extension || getExtension(resource.fileName || sourceUrl, true)
  const downloaded = await downloadUrlBook(sourceUrl, extension, undefined, ports)
  if (!downloaded.ok) {
    return resource
  }
  if (!ports.fileImporter) {
    return resource
  }
  const imported = await ports.fileImporter.importFile(downloaded.handle, {
    fileName: resource.fileName || downloaded.fileName,
  })
  if (downloaded.cachePath) {
    await visitor.deleteFile(downloaded.cachePath).catch(() => undefined)
  }
  return { ...resource, handle: imported.handle, simpleId: imported.simpleId, size: imported.size, opfs: true }
}

export const discardDownloadedUrlBook = async (cachePath: string, ports?: UrlBookPorts) => {
  if (!cachePath || !ports) {
    return
  }
  try {
    await ports.fileVisitor.deleteFile(cachePath)
  } catch {
    // Leaving the form must not surface a delete failure.
  }
}
