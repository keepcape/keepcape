import { computeUniqueId } from '@foxycape/core/kernal/common/uuid'
import { getHostContext, hasHostContext } from '@/hostContext'
import { sanitizeFileName } from '@/fileVisitor'
import { TableNames } from '@/stores/TableNames'
import type { StoredFulltextTranslation } from '@/storage/IFulltextTranslationStorage'
import { serializeTranslateOptionsForCacheKey, type TranslateOptions } from '@/services/translator/ITranslator'
import { validateTextTranslateResult } from './validator'
import type { TextTranslateResult, TextTranslateSegment } from './types'
import { FULLTEXT_TRANSLATE_DIR } from './paths'

export type { StoredFulltextTranslation }

export { FULLTEXT_TRANSLATE_DIR }
export const TRANSLATE_HINTS_TABLE = TableNames.TranslateHintsTableName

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

const readJsonFile = async <T>(path: string): Promise<T | null> => {
  if (!hasHostContext()) {
    return null
  }
  const { fileVisitor } = getHostContext()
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

const writeJsonFile = async (path: string, payload: unknown): Promise<void> => {
  if (!hasHostContext()) {
    return
  }
  const { fileVisitor } = getHostContext()
  if (!fileVisitor.supportFileSystem()) {
    return
  }
  await fileVisitor.saveFile(
    new Blob([JSON.stringify(payload)], { type: 'application/json' }),
    path,
    { opfs: true },
  )
}

const readStoredTranslation = async (key: string) => {
  if (!hasHostContext() || !key) {
    return undefined
  }
  const { storage, account } = getHostContext()
  return storage.fulltextTranslation.get(await account.getOwnerId(), key)
}

const writeStoredTranslation = async (row: StoredFulltextTranslation) => {
  if (!hasHostContext() || !row.simpleId || !row.cacheKey) {
    return
  }
  const { storage, account } = getHostContext()
  await storage.fulltextTranslation.put(await account.getOwnerId(), row)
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
  key: string,
): Promise<TextTranslateResult | null> => {
  const stored = await readStoredTranslation(key)
  if (stored?.contentType === 'text') {
    const result = toTranslateResult(stored)
    if (validateTextTranslateResult(result)) {
      return result
    }
  }
  const parsed = await readJsonFile<TextTranslateResult>(toFilePath(`${key}.json`))
  return parsed && validateTextTranslateResult(parsed) ? parsed : null
}

export const saveCachedTranslationResult = async (
  key: string,
  result: TextTranslateResult,
  simpleId?: string,
): Promise<void> => {
  if (!validateTextTranslateResult(result)) {
    return
  }
  if (simpleId) {
    await writeStoredTranslation({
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
    await writeJsonFile(toFilePath(`${key}.json`), result)
  } catch {
    // Local cache is optional.
  }
}

export const loadCachedTocPayload = async (key: string): Promise<TextTranslateSegment[] | null> => {
  const stored = await readStoredTranslation(key)
  if (stored?.contentType === 'toc' && Array.isArray(stored.segments)) {
    return stored.segments
  }
  const parsed = await readJsonFile<TextTranslateSegment[]>(toFilePath(`toc-${key}.json`))
  if (!parsed || !Array.isArray(parsed)) {
    return null
  }
  return parsed
}

export const saveCachedTocPayload = async (
  key: string,
  segments: TextTranslateSegment[],
  simpleId?: string,
  to?: string,
  options?: TranslateOptions,
): Promise<void> => {
  if (simpleId) {
    await writeStoredTranslation({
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
    await writeJsonFile(toFilePath(`toc-${key}.json`), segments)
  } catch {
    // Local cache is optional.
  }
}

export const loadCachedGroupResult = async <T>(fileName: string): Promise<T | null> =>
  readJsonFile<T>(toFilePath(fileName))

export const saveCachedGroupResult = async (fileName: string, payload: unknown): Promise<void> => {
  try {
    await writeJsonFile(toFilePath(fileName), payload)
  } catch {
    // Local cache is optional.
  }
}

export const loadTranslationHint = async (simpleId: string, to: string): Promise<string> => {
  if (!hasHostContext()) {
    return ''
  }
  const stored = await getHostContext().storage.kv.get<{ hints?: string }>(
    TRANSLATE_HINTS_TABLE,
    `${simpleId}:${to}`,
  )
  return stored?.hints?.trim() ?? ''
}

export const saveTranslationHint = async (
  simpleId: string,
  to: string,
  hints: string,
): Promise<void> => {
  if (!hasHostContext() || !hints.trim()) {
    return
  }
  await getHostContext().storage.kv.set(TRANSLATE_HINTS_TABLE, `${simpleId}:${to}`, { hints })
}
