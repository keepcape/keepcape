import { openHttpByteSource } from '@foxycape/core/kernal/io/HttpByteSource'
import { computeMd5 } from '@/crypto/MD5'
import { getHostContext, hasHostContext } from '@/hostContext'
import { simpleIdFromByteSource } from '@/fileVisitor/simpleIdSample'
import { provisionalRemoteMaterial } from '../provisionalSimpleId'
import { opdsDownloadFileName, parseOpenSearchTemplate, parseOpdsFeed, type OpdsFeedPage } from './opdsFeed'

export type OpdsPickedBook = {
  id: string
  title: string
  downloadUrl: string
  extension: string
}

const catalogHeaders = (accept: string | undefined) => {
  const headers: Record<string, string> = {
    // Some catalogs reject clients that do not look like a browser.
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  }
  if (accept) {
    headers.Accept = accept
  }
  return headers
}

const abortError = () => {
  const error = new Error('The operation was aborted.')
  error.name = 'AbortError'
  return error
}

const md5OfBlob = async (blob: Blob) => {
  const worker = hasHostContext() ? getHostContext().globalWorker : undefined
  if (worker) {
    return worker.computeMd5(blob)
  }
  return computeMd5(blob)
}

const searchTemplateCache = new Map<string, string>()

export const fetchOpdsSearchTemplate = async (descriptorUrl: string, signal?: AbortSignal) => {
  const cached = searchTemplateCache.get(descriptorUrl)
  if (cached) {
    return cached
  }
  if (!hasHostContext()) {
    return ''
  }
  if (signal?.aborted) {
    throw abortError()
  }
  const abortController = new AbortController()
  const onAbort = () => abortController.abort()
  signal?.addEventListener('abort', onAbort)
  try {
    const body: unknown = await getHostContext().httpClient.get(descriptorUrl, {
      responseType: 'text',
      headers: catalogHeaders('application/opensearchdescription+xml, application/xml;q=0.9'),
      requireCORSProxy: true,
      abortController,
    })
    if (typeof body !== 'string') {
      return ''
    }
    const template = parseOpenSearchTemplate(body, descriptorUrl)
    if (template) {
      searchTemplateCache.set(descriptorUrl, template)
    }
    return template
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') {
      throw error
    }
    return ''
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}

export const fetchOpdsFeed = async (
  url: string,
  accept: string | undefined,
  signal?: AbortSignal,
): Promise<OpdsFeedPage> => {
  if (!hasHostContext()) {
    throw new Error('Could not load the catalog')
  }
  if (signal?.aborted) {
    throw abortError()
  }
  const abortController = new AbortController()
  const onAbort = () => abortController.abort()
  signal?.addEventListener('abort', onAbort)
  try {
    const body: unknown = await getHostContext().httpClient.get(url, {
      responseType: 'text',
      headers: catalogHeaders(accept),
      requireCORSProxy: true,
      abortController,
    })
    return parseOpdsFeed(body, url)
  } finally {
    signal?.removeEventListener('abort', onAbort)
  }
}

export const materializeOpdsBook = async (book: OpdsPickedBook) => {
  const extension = book.extension.startsWith('.') ? book.extension : `.${book.extension}`
  const fileName = opdsDownloadFileName(book.title, book.extension)
  const remoteId = book.id.trim() || book.downloadUrl.trim()
  const provisional = provisionalRemoteMaterial('opds', remoteId, 0)
  if (provisional) {
    return {
      simpleId: provisional.simpleId,
      handle: book.downloadUrl,
      fileName,
      extension,
      size: provisional.size,
      customFileId: book.downloadUrl.trim() || provisional.customFileId,
    }
  }
  if (!hasHostContext()) {
    throw new Error('Could not download this book')
  }
  const source = await openHttpByteSource(getHostContext().httpClient, book.downloadUrl, {
    requireCORSProxy: true,
  })
  try {
    const simpleId = await simpleIdFromByteSource(source, md5OfBlob)
    return {
      simpleId,
      handle: book.downloadUrl,
      fileName,
      extension,
      size: source.size,
      customFileId: book.downloadUrl,
    }
  } finally {
    await source.close()
  }
}
