import { computeUniqueId } from '@foxycape/core/kernal/common/uuid'
import type { IFileVisitor } from '@/fileVisitor'
import { sanitizeFileName } from '@/fileVisitor'
import type { IOwner } from '@/identity/IOwner'
import type { IStorage } from '@/storage/IStorage'
import { TableNames } from '@/stores/TableNames'
import type { StoredFulltextTranslation } from '@/storage/IFulltextTranslationStorage'
import { serializeTranslateOptionsForCacheKey, type TranslateOptions } from '@/services/translator/ITranslator'
import { validateTextTranslateResult } from './validator'
import type { TextTranslateResult, TextTranslateSegment } from './types'
import { FULLTEXT_TRANSLATE_DIR } from './paths'

export type { StoredFulltextTranslation }

export { FULLTEXT_TRANSLATE_DIR }
export const TRANSLATE_HINTS_TABLE = TableNames.TranslateHintsTableName

export type FulltextCachePorts = {
  fileVisitor?: IFileVisitor
  storage?: Pick<IStorage, 'fulltextTranslation' | 'kv'>
  owner?: IOwner
}

const toFilePath = (name: string) => `${FULLTEXT_TRANSLATE_DIR}/${sanitizeFileName(name)}`

export const buildFulltextCacheKey = (
  simpleId: string,
  docUrl: string,
  to: string,
  options?: TranslateOptions,
): string =>
  computeUniqueId(`${simpleId}-${docUrl}-${to}-${serializeTranslateOptionsForCacheKey(options)}`)

export const buildTocCacheKey = (
  simpleId: string,
  to: string,
  options?: TranslateOptions,
): string =>
  computeUniqueId(`${simpleId}-toc-${to}-${serializeTranslateOptionsForCacheKey(options)}`)

const readJsonFile = async <T>(ports: FulltextCachePorts | undefined, path: string): Promise<T | null> => {
  const fileVisitor = ports?.fileVisitor
  if (!fileVisitor) {
    return null
  }
  if (!fileVisitor.supportFileSystem()) {
    return null
  }
  try {
    if (!(await fileVisitor.exists(path))) {
      return null
    }
    const blob = await fileVisitor.readFile(path)
    if (!blob || blob.size === 0) {
      return null
    }
    return JSON.parse(await blob.text()) as T
  } catch {
    return null
  }
}

const writeJsonFile = async (
  ports: FulltextCachePorts | undefined,
  path: string,
  payload: unknown,
): Promise<void> => {
  const fileVisitor = ports?.fileVisitor
  if (!fileVisitor) {
    return
  }
  if (!fileVisitor.supportFileSystem()) {
    return
  }
  await fileVisitor.saveFile(
    new Blob([JSON.stringify(payload)], { type: 'application/json' }),
    path,
    { opfs: true },
  )
}

const readStoredTranslation = async (ports: FulltextCachePorts | undefined, key: string) => {
  if (!ports?.storage || !ports.owner || !key) {
    return undefined
  }
  return ports.storage.fulltextTranslation.get(await ports.owner.getOwnerId(), key)
}

const writeStoredTranslation = async (
  ports: FulltextCachePorts | undefined,
  row: StoredFulltextTranslation,
) => {
  if (!ports?.storage || !ports.owner || !row.simpleId || !row.cacheKey) {
    return
  }
  await ports.storage.fulltextTranslation.put(await ports.owner.getOwnerId(), row)
}

const toTranslateResult = (stored: StoredFulltextTranslation): TextTranslateResult => ({
  simpleId: stored.simpleId,
  docUrl: stored.docUrl,
  to: stored.to,
  type: stored.type,
  platformId: stored.platformId,
  model: stored.model,
  segments: stored.segments ?? [],
})

export const loadCachedTranslationResult = async (
  ports: FulltextCachePorts | undefined,
  key: string,
): Promise<TextTranslateResult | null> => {
  const stored = await readStoredTranslation(ports, key)
  if (stored?.contentType === 'text') {
    const result = toTranslateResult(stored)
    if (validateTextTranslateResult(result)) {
      return result
    }
  }
  const parsed = await readJsonFile<TextTranslateResult>(ports, toFilePath(`${key}.json`))
  return parsed && validateTextTranslateResult(parsed) ? parsed : null
}

export const saveCachedTranslationResult = async (
  ports: FulltextCachePorts | undefined,
  key: string,
  result: TextTranslateResult,
  simpleId?: string,
): Promise<void> => {
  if (!validateTextTranslateResult(result)) {
    return
  }
  if (simpleId) {
    await writeStoredTranslation(ports, {
      cacheKey: key,
      simpleId,
      docUrl: result.docUrl ?? '',
      to: result.to ?? '',
      type: result.type ?? '',
      contentType: 'text',
      platformId: result.platformId ?? '',
      model: result.model ?? '',
      segments: result.segments,
    })
  }
  try {
    await writeJsonFile(ports, toFilePath(`${key}.json`), result)
  } catch {
    // Local cache is optional.
  }
}

export const loadCachedTocPayload = async (
  ports: FulltextCachePorts | undefined,
  key: string,
): Promise<TextTranslateSegment[] | null> => {
  const stored = await readStoredTranslation(ports, key)
  if (stored?.contentType === 'toc' && Array.isArray(stored.segments)) {
    return stored.segments
  }
  const parsed = await readJsonFile<TextTranslateSegment[]>(ports, toFilePath(`toc-${key}.json`))
  if (!parsed || !Array.isArray(parsed)) {
    return null
  }
  return parsed
}

export const saveCachedTocPayload = async (
  ports: FulltextCachePorts | undefined,
  key: string,
  segments: TextTranslateSegment[],
  simpleId?: string,
  to?: string,
  options?: TranslateOptions,
): Promise<void> => {
  if (simpleId) {
    await writeStoredTranslation(ports, {
      cacheKey: key,
      simpleId,
      docUrl: '',
      to: to ?? '',
      type: options?.type ?? '',
      contentType: 'toc',
      platformId: options?.platformId ?? '',
      model: options?.model ?? '',
      segments,
    })
  }
  try {
    await writeJsonFile(ports, toFilePath(`toc-${key}.json`), segments)
  } catch {
    // Local cache is optional.
  }
}

export const loadCachedGroupResult = async <T>(
  ports: FulltextCachePorts | undefined,
  fileName: string,
): Promise<T | null> =>
  readJsonFile<T>(ports, toFilePath(fileName))

export const saveCachedGroupResult = async (
  ports: FulltextCachePorts | undefined,
  fileName: string,
  payload: unknown,
): Promise<void> => {
  try {
    await writeJsonFile(ports, toFilePath(fileName), payload)
  } catch {
    // Local cache is optional.
  }
}

export const loadTranslationHint = async (
  ports: FulltextCachePorts | undefined,
  simpleId: string,
  to: string,
): Promise<string> => {
  if (!ports?.storage) {
    return ''
  }
  const stored = await ports.storage.kv.get<{ hints?: string }>(
    TRANSLATE_HINTS_TABLE,
    `${simpleId}:${to}`,
  )
  return stored?.hints?.trim() ?? ''
}

export const saveTranslationHint = async (
  ports: FulltextCachePorts | undefined,
  simpleId: string,
  to: string,
  hints: string,
): Promise<void> => {
  if (!ports?.storage || !hints.trim()) {
    return
  }
  await ports.storage.kv.set(TRANSLATE_HINTS_TABLE, `${simpleId}:${to}`, { hints })
}
