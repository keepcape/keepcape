import { openHttpByteSource } from '@foxycape/core/kernal/io/HttpByteSource'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { computeMd5 } from '@/crypto/MD5'
import { simpleIdFromByteSource } from '@/fileVisitor/simpleIdSample'
import { provisionalRemoteMaterial } from '@/resource'
import type { INetdisk, NetdiskEntry, NetdiskListInput, NetdiskPage } from '@/netdisk/INetdisk'
import type { IGlobalWorker } from '@/workers/IGlobalWorker'
import {
  opdsDownloadFileName,
  opdsSearchUrl,
  parseOpenSearchTemplate,
  parseOpdsFeed,
  type OpdsEntry,
  type OpdsFeedPage,
} from './opdsFeed'

export type OpdsPickedBook = {
  id: string
  title: string
  downloadUrl: string
  extension: string
}

export type OpdsCatalogDeps = {
  httpClient: IHttpClient
  worker: Pick<IGlobalWorker, 'computeMd5'>
}

const catalogHeaders = (accept: string | undefined) => {
  const headers: Record<string, string> = {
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

const toEntry = (entry: OpdsEntry): NetdiskEntry => ({
  id: entry.isFolder ? entry.feedUrl?.trim() || entry.id : entry.id,
  name: entry.title,
  isFolder: entry.isFolder,
  size: 0,
  modifiedAt: entry.issueDate,
  author: entry.author,
  coverUrl: entry.coverUrl,
  downloadUrl: entry.downloadUrl,
  extension: entry.extension,
})

export const createOpdsCatalog = (deps: OpdsCatalogDeps): INetdisk => {
  const searchTemplateCache = new Map<string, string>()
  const feedSearchCache = new Map<string, OpdsFeedPage['search']>()

  const md5OfBlob = async (blob: Blob) => {
    const hashed = await deps.worker.computeMd5(blob)
    return hashed || computeMd5(blob)
  }

  const fetchSearchTemplate = async (descriptorUrl: string, signal?: AbortSignal) => {
    const cached = searchTemplateCache.get(descriptorUrl)
    if (cached) {
      return cached
    }
    if (signal?.aborted) {
      throw abortError()
    }
    const abortController = new AbortController()
    const onAbort = () => abortController.abort()
    signal?.addEventListener('abort', onAbort)
    try {
      const body: unknown = await deps.httpClient.get(descriptorUrl, {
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

  const fetchFeed = async (url: string, accept: string | undefined, signal?: AbortSignal): Promise<OpdsFeedPage> => {
    if (signal?.aborted) {
      throw abortError()
    }
    const abortController = new AbortController()
    const onAbort = () => abortController.abort()
    signal?.addEventListener('abort', onAbort)
    try {
      const body: unknown = await deps.httpClient.get(url, {
        responseType: 'text',
        headers: catalogHeaders(accept),
        requireCORSProxy: true,
        abortController,
      })
      const page = parseOpdsFeed(body, url)
      feedSearchCache.set(url, page.search)
      return page
    } finally {
      signal?.removeEventListener('abort', onAbort)
    }
  }

  const resolveSearchUrl = async (folderId: string, keyword: string, signal?: AbortSignal) => {
    let search = feedSearchCache.get(folderId)
    if (!search) {
      const page = await fetchFeed(folderId, undefined, signal)
      search = page.search
    }
    if (search?.template) {
      return opdsSearchUrl(search.template, keyword)
    }
    if (search?.descriptorUrl) {
      const template = await fetchSearchTemplate(search.descriptorUrl, signal)
      if (template) {
        return opdsSearchUrl(template, keyword)
      }
    }
    return ''
  }

  const materializeBook = async (book: OpdsPickedBook) => {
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
    const source = await openHttpByteSource(deps.httpClient, book.downloadUrl, {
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

  const list = async (input: NetdiskListInput): Promise<NetdiskPage> => {
    const folderId = input.folderId?.trim() ?? ''
    const keyword = input.keyword?.trim() ?? ''
    let url = input.cursor?.trim() || folderId
    if (keyword && !input.cursor) {
      url = await resolveSearchUrl(folderId, keyword, input.signal)
      if (!url) {
        return { entries: [] }
      }
    }
    if (!url) {
      return { entries: [] }
    }
    const page = await fetchFeed(url, undefined, input.signal)
    let searchTemplate = page.search?.template
    if (!searchTemplate && page.search?.descriptorUrl) {
      searchTemplate = await fetchSearchTemplate(page.search.descriptorUrl, input.signal)
    }
    return {
      entries: page.entries.map(toEntry),
      nextCursor: page.nextUrl,
      searchTemplate: searchTemplate || undefined,
      searchDescriptorUrl: page.search?.descriptorUrl,
    }
  }

  return {
    id: 'opds',
    list,
    resolveDownload: async (entry) => ({
      url: entry.downloadUrl?.trim() || '',
      fileName: entry.name,
      size: entry.size,
    }),
    materialize: (entry) =>
      materializeBook({
        id: entry.id,
        title: entry.name,
        downloadUrl: entry.downloadUrl?.trim() || '',
        extension: entry.extension?.trim() || '',
      }),
  }
}
