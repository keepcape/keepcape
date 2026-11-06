import { getHostContext, hasHostContext } from '@/hostContext'
import { sanitizeFileName } from '@/fileVisitor'
import { createSpineTextResult, type SpineTextResult } from './ITextBuilder'

export const SPINE_TEXTS_DIR = 'spine-texts'
export const SPINE_TEXTS_CACHE_VERSION = 1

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

export const isOnBookshelf = async (simpleId?: string): Promise<boolean> => {
  const id = normalizeSimpleId(simpleId)
  if (!id || !hasHostContext()) {
    return false
  }
  try {
    const { storage, account } = getHostContext()
    const ownerId = await account.getOwnerId()
    const row = await storage.resource.getBySimpleId(ownerId, id)
    return row != null
  } catch {
    return false
  }
}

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

export const loadSpineTextsFile = async (
  simpleId: string | undefined,
  expectedUrls: string[],
): Promise<SpineTextResult[] | undefined> => {
  const id = normalizeSimpleId(simpleId)
  if (!id || !hasHostContext()) {
    return undefined
  }
  if (!(await isOnBookshelf(id))) {
    return undefined
  }
  try {
    const { fileVisitor } = getHostContext()
    if (!fileVisitor.supportFileSystem()) {
      return undefined
    }
    const blob = await fileVisitor.readFile(toSpineTextsFilePath(id))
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

export const saveSpineTextsFile = async (
  simpleId: string | undefined,
  texts: SpineTextResult[],
): Promise<void> => {
  const id = normalizeSimpleId(simpleId)
  if (!id || texts.length === 0 || !hasHostContext()) {
    return
  }
  if (!(await isOnBookshelf(id))) {
    return
  }
  try {
    const { fileVisitor } = getHostContext()
    if (!fileVisitor.supportFileSystem()) {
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
    await fileVisitor.saveFile(new Blob([JSON.stringify(payload)], { type: 'application/json' }), toSpineTextsFilePath(id), {
      opfs: true,
    })
  } catch {
    // Persistence is optional; TTS / AI can keep using the in-memory texts.
  }
}

export const deleteSpineTextsFile = async (simpleId?: string): Promise<void> => {
  const id = normalizeSimpleId(simpleId)
  if (!id || !hasHostContext()) {
    return
  }
  try {
    await getHostContext().fileVisitor.deleteFile(toSpineTextsFilePath(id))
  } catch {
    // Deleting the text cache must not block removing the book.
  }
}
