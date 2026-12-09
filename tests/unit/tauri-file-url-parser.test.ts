import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import type { IInternalUrlBuilder } from '@foxycape/core/kernal/services/internalUrlBuilder/IInternalUrlBuilder'
import type { ILocale } from '@foxycape/core/kernal'
import type { IFileVisitor } from '@/fileVisitor'
import { resetRemoteDownloadSessions } from '@/reader/remoteDownloadSession'
import { FileUrlParser } from '../../src-tauri/src/FileUrlParser'

const createLocale = (): ILocale => ({
  onLanguageChange: () => () => undefined,
  getText: (_key, defaultText) => defaultText,
  changeLanguage: async () => undefined,
  getCurrentLanguage: () => 'en-us',
  getSupportedLanguages: () => [],
  dispose: async () => undefined,
})

const createParser = (httpGet: IHttpClient['get'], fileVisitor?: IFileVisitor) => {
  const httpClient = { get: httpGet } as IHttpClient
  const internalUrlBuilder = {
    getAbsoluteUrl: async (url: string) => url,
  } as IInternalUrlBuilder
  return new FileUrlParser(
    httpClient,
    internalUrlBuilder,
    createLocale(),
    [],
    undefined,
    fileVisitor,
  )
}

describe('Tauri FileUrlParser', () => {
  afterEach(() => {
    resetRemoteDownloadSessions()
  })

  it('reports a missing local file without an HTTP request', async () => {
    const httpGet = vi.fn()
    const fileVisitor = {
      readFile: vi.fn(),
      getFileLength: async () => 0,
    } as IFileVisitor

    const parser = createParser(httpGet, fileVisitor)
    await expect(
      parser.parse('/home/user/missing/book.epub', {
        requireMaterializedFile: false,
        extension: '.epub',
      }),
    ).rejects.toThrow('This file no longer exists.')
    expect(httpGet).not.toHaveBeenCalled()
  })
})
