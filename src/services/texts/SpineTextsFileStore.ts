import { sanitizeFileName, type IFileVisitor } from '@/fileVisitor'
import { SPINE_TEXTS_DIR, type ISpineTextsFileStore } from './ISpineTextsFileStore'
import { createSpineTextResult, type SpineTextResult } from './ITextBuilder'

const SPINE_TEXTS_CACHE_VERSION = 1

type SpineTextsCacheItem = {
  url: string
  text: string
  breaks?: number[]
}

type SpineTextsCacheFile = {
  version: number
  simpleId: string
  items: SpineTextsCacheItem[]
}

const normalizeSimpleId = (simpleId?: string) => simpleId?.trim() ?? ''

export const toSpineTextsFilePath = (simpleId: string) =>
  `${SPINE_TEXTS_DIR}/${sanitizeFileName(normalizeSimpleId(simpleId))}.json`

const isValidCache = (
  payload: unknown,
  simpleId: string,
  expectedUrls: string[],
): payload is SpineTextsCacheFile => {
  if (!payload || typeof payload !== 'object') {
    return false
  }
  const file = payload as SpineTextsCacheFile
  if (file.version !== SPINE_TEXTS_CACHE_VERSION || file.simpleId !== simpleId) {
    return false
  }
  if (!Array.isArray(file.items) || file.items.length !== expectedUrls.length) {
    return false
  }
  return file.items.every((item, index) => {
    if (
      item == null ||
      typeof item.url !== 'string' ||
      typeof item.text !== 'string' ||
      item.url !== expectedUrls[index]
    ) {
      return false
    }
    if (item.breaks === undefined) {
      return true
    }
    return Array.isArray(item.breaks) && item.breaks.every((value) => Number.isFinite(value))
  })
}

export class SpineTextsFileStore implements ISpineTextsFileStore {
  constructor(
    private readonly fileVisitor: IFileVisitor,
    private readonly isOnBookshelf: (simpleId: string) => Promise<boolean>,
  ) {}

  private readonly bookIsOnShelf = async (simpleId: string) => {
    try {
      return await this.isOnBookshelf(simpleId)
    } catch {
      return false
    }
  }

  load = async (
    simpleId: string | undefined,
    expectedUrls: string[],
  ): Promise<SpineTextResult[] | undefined> => {
    const id = normalizeSimpleId(simpleId)
    if (!id || !(await this.bookIsOnShelf(id))) {
      return undefined
    }
    try {
      if (!this.fileVisitor.supportFileSystem()) {
        return undefined
      }
      const blob = await this.fileVisitor.readFile(toSpineTextsFilePath(id))
      if (!blob || blob.size === 0) {
        return undefined
      }
      const parsed: unknown = JSON.parse(await blob.text())
      if (!isValidCache(parsed, id, expectedUrls)) {
        return undefined
      }
      return parsed.items.map((item, index) => createSpineTextResult(item.url, item.text, index, item.breaks))
    } catch {
      return undefined
    }
  }

  save = async (simpleId: string | undefined, texts: SpineTextResult[]): Promise<void> => {
    const id = normalizeSimpleId(simpleId)
    if (!id || texts.length === 0 || !(await this.bookIsOnShelf(id))) {
      return
    }
    try {
      if (!this.fileVisitor.supportFileSystem()) {
        return
      }
      const payload: SpineTextsCacheFile = {
        version: SPINE_TEXTS_CACHE_VERSION,
        simpleId: id,
        items: texts.map((item) => ({
          url: item.url,
          text: item.text,
          ...(item.breaks !== undefined ? { breaks: item.breaks } : {}),
        })),
      }
      await this.fileVisitor.saveFile(
        new Blob([JSON.stringify(payload)], { type: 'application/json' }),
        toSpineTextsFilePath(id),
        { opfs: true },
      )
    } catch {
      // Persistence is optional; TTS / AI can keep using the in-memory texts.
    }
  }

  delete = async (simpleId?: string): Promise<void> => {
    const id = normalizeSimpleId(simpleId)
    if (!id) {
      return
    }
    try {
      await this.fileVisitor.deleteFile(toSpineTextsFilePath(id))
    } catch {
      // Deleting the text cache must not block removing the book.
    }
  }
}
