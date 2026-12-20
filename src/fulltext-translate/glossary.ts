import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { IOwner } from '@/identity/IOwner'
import type { IStorage } from '@/storage/IStorage'
import { TableNames } from '@/stores/TableNames'
import type { TextTranslateResult } from './types'

export const BOOK_GLOSSARY_TABLE = TableNames.BookGlossaryTableName

export const GLOSSARY_EXTRACT_CHAR_LIMIT = 20000
export const GLOSSARY_EXTRACT_SPINE_LIMIT = 4

export type BookGlossaryKind = 'person' | 'place' | 'term' | 'other'

export type BookGlossaryEntry = {
  id: string
  source: string
  target: string
  previousTarget?: string
  aliases?: string[]
  locked: boolean
  kind?: BookGlossaryKind
}

export type BookGlossary = {
  simpleId: string
  to: string
  revision: number
  extracted: boolean
  entries: BookGlossaryEntry[]
}

export const glossaryStorageKey = (simpleId: string, to: string) => `${simpleId}:${to}`

export const parseGlossarySyncKey = (key: string) => {
  const index = key.indexOf(':')
  if (index <= 0 || index >= key.length - 1) {
    return undefined
  }
  return { simpleId: key.slice(0, index), to: key.slice(index + 1) }
}

export const createEmptyGlossary = (simpleId: string, to: string): BookGlossary => ({
  simpleId,
  to,
  revision: 0,
  extracted: false,
  entries: [],
})

const normalizeName = (value: string) => value.trim().replace(/\s+/g, ' ')

export const lockedGlossaryEntries = (glossary: BookGlossary): BookGlossaryEntry[] =>
  glossary.entries.filter((entry) => entry.locked && normalizeName(entry.source) && normalizeName(entry.target))

export const formatGlossaryPromptBlock = (glossary: BookGlossary): string => {
  const locked = lockedGlossaryEntries(glossary)
  if (locked.length === 0) {
    return ''
  }
  return [
    'You MUST use these exact target names whenever the source form appears.',
    'Do not vary the translation, transliterate differently, or leave the source form untranslated.',
    ...locked.map((entry) => `- ${entry.source} → ${entry.target}`),
  ].join('\n')
}

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const isLatinName = (value: string) =>
  /[A-Za-z]/.test(value) && !/[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uac00-\ud7af]/.test(value)

export const replaceGlossaryToken = (text: string, from: string, to: string): string => {
  const source = normalizeName(from)
  const target = normalizeName(to)
  if (!source || !target || source === target || !text) {
    return text
  }
  if (isLatinName(source)) {
    const pattern = new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(source)}(?![A-Za-z0-9])`, 'g')
    return text.replace(pattern, target)
  }
  return text.split(source).join(target)
}

const replacementTermsFor = (entry: BookGlossaryEntry): string[] => {
  const terms = [
    ...(entry.aliases ?? []),
    entry.previousTarget ?? '',
    entry.source,
  ]
    .map(normalizeName)
    .filter((term) => term && term !== normalizeName(entry.target))
  return [...new Set(terms)].sort((a, b) => b.length - a.length)
}

export const applyLockedGlossary = (text: string, glossary: BookGlossary): string => {
  const locked = lockedGlossaryEntries(glossary)
    .slice()
    .sort((a, b) => normalizeName(b.source).length - normalizeName(a.source).length)
  if (!text || locked.length === 0) {
    return text
  }
  return locked.reduce((current, entry) => {
    let next = current
    for (const term of replacementTermsFor(entry)) {
      next = replaceGlossaryToken(next, term, entry.target)
    }
    return next
  }, text)
}

export const applyGlossaryToTextTranslateResult = (
  result: TextTranslateResult,
  glossary: BookGlossary,
): TextTranslateResult => {
  if (lockedGlossaryEntries(glossary).length === 0) {
    return result
  }
  return {
    ...result,
    segments: result.segments.map((segment) => ({
      ...segment,
      translatedText: applyLockedGlossary(segment.translatedText, glossary),
    })),
  }
}

export const applyGlossaryToDomTree = (root: Node, glossary: BookGlossary): number => {
  if (lockedGlossaryEntries(glossary).length === 0) {
    return 0
  }
  let changed = 0
  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const current = node.textContent ?? ''
      const next = applyLockedGlossary(current, glossary)
      if (next !== current) {
        node.textContent = next
        changed += 1
      }
      return
    }
    node.childNodes.forEach(visit)
  }
  visit(root)
  return changed
}

const isGlossaryEntry = (value: unknown): value is BookGlossaryEntry => {
  if (!value || typeof value !== 'object') {
    return false
  }
  const entry = value as BookGlossaryEntry
  return typeof entry.id === 'string' && typeof entry.source === 'string' && typeof entry.target === 'string'
}

export const parseStoredGlossary = (
  stored: unknown,
  simpleId: string,
  to: string,
): BookGlossary => {
  const fallback = createEmptyGlossary(simpleId, to)
  if (!stored || typeof stored !== 'object') {
    return fallback
  }
  const raw = stored as Partial<BookGlossary>
  return {
    simpleId,
    to,
    revision: typeof raw.revision === 'number' ? raw.revision : 0,
    extracted: raw.extracted === true,
    entries: Array.isArray(raw.entries) ? raw.entries.filter(isGlossaryEntry) : [],
  }
}

export type BookGlossaryPorts = {
  storage: Pick<IStorage, 'bookGlossary'>
  owner: IOwner
}

export const loadBookGlossary = async (
  ports: BookGlossaryPorts | undefined,
  simpleId: string,
  to: string,
): Promise<BookGlossary> => {
  if (!simpleId || !to || !ports) {
    return createEmptyGlossary(simpleId, to)
  }
  const stored = await ports.storage.bookGlossary.get(await ports.owner.getOwnerId(), simpleId, to)
  return parseStoredGlossary(stored, simpleId, to)
}

export const saveBookGlossary = async (
  ports: BookGlossaryPorts | undefined,
  glossary: BookGlossary,
): Promise<void> => {
  if (!glossary.simpleId || !glossary.to || !ports) {
    return
  }
  await ports.storage.bookGlossary.save(await ports.owner.getOwnerId(), glossary)
}

export const collectGlossarySample = (spines: Array<{ text?: string }>): string => {
  let sample = ''
  for (const spine of spines.slice(0, GLOSSARY_EXTRACT_SPINE_LIMIT)) {
    const text = (spine.text ?? '').trim()
    if (!text) {
      continue
    }
    const separator = sample ? '\n' : ''
    const remaining = GLOSSARY_EXTRACT_CHAR_LIMIT - sample.length - separator.length
    if (remaining <= 0) {
      break
    }
    const chunk = text.length > remaining ? text.slice(0, remaining) : text
    if (!chunk) {
      break
    }
    sample += separator + chunk
    if (sample.length >= GLOSSARY_EXTRACT_CHAR_LIMIT) {
      break
    }
  }
  return sample
}

export const parseExtractedGlossaryEntries = (content: string): Array<Pick<BookGlossaryEntry, 'source' | 'target' | 'kind'>> => {
  const trimmed = content.trim()
  if (!trimmed) {
    return []
  }
  let jsonStr = trimmed
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (fenced) {
    jsonStr = fenced[1].trim()
  }
  try {
    const parsed = JSON.parse(jsonStr) as { entries?: unknown }
    if (!Array.isArray(parsed.entries)) {
      return []
    }
    return parsed.entries.flatMap((item) => {
      if (!item || typeof item !== 'object') {
        return []
      }
      const source = normalizeName(String((item as { source?: string }).source ?? ''))
      const target = normalizeName(String((item as { target?: string }).target ?? ''))
      if (!source || !target) {
        return []
      }
      const kind = (item as { kind?: BookGlossaryKind }).kind
      return [{ source, target, kind }]
    })
  } catch {
    return []
  }
}

export const mergeExtractedEntries = (
  glossary: BookGlossary,
  extracted: Array<Pick<BookGlossaryEntry, 'source' | 'target' | 'kind'>>,
): BookGlossary => {
  const entries = glossary.entries.slice()
  const bySource = new Map(entries.map((entry) => [normalizeName(entry.source).toLowerCase(), entry]))
  for (const item of extracted) {
    const key = normalizeName(item.source).toLowerCase()
    if (!key || bySource.has(key)) {
      continue
    }
    const entry: BookGlossaryEntry = {
      id: getRandomId(true),
      source: item.source,
      target: item.target,
      locked: false,
      kind: item.kind,
    }
    entries.push(entry)
    bySource.set(key, entry)
  }
  return {
    ...glossary,
    extracted: true,
    revision: glossary.revision + 1,
    entries,
  }
}

export const lockGlossaryEntry = (glossary: BookGlossary, entryId: string): BookGlossary => ({
  ...glossary,
  revision: glossary.revision + 1,
  entries: glossary.entries.map((entry) =>
    entry.id === entryId ? { ...entry, locked: true } : entry,
  ),
})

export const renameGlossaryEntry = (
  glossary: BookGlossary,
  entryId: string,
  nextTarget: string,
): BookGlossary => {
  const target = normalizeName(nextTarget)
  if (!target) {
    return glossary
  }
  return {
    ...glossary,
    revision: glossary.revision + 1,
    entries: glossary.entries.map((entry) => {
      if (entry.id !== entryId) {
        return entry
      }
      const previous = normalizeName(entry.target)
      if (previous === target) {
        return { ...entry, locked: true }
      }
      const aliases = [...new Set([...(entry.aliases ?? []), previous, entry.previousTarget ?? ''])]
        .map(normalizeName)
        .filter((item) => item && item !== target)
      return {
        ...entry,
        target,
        previousTarget: previous || entry.previousTarget,
        aliases,
        locked: true,
      }
    }),
  }
}

export const buildGlossaryExtractPrompt = (sample: string, languageTitle: string, languageCode: string) => [
  'Extract proper names from the opening of this book for a translation glossary.',
  'Only include person names, place names, and distinctive terms that appear in the excerpt.',
  `Suggest a natural ${languageTitle} (${languageCode}) rendering for each source form.`,
  'Do not lock anything. Do not summarize the plot. Max 40 entries.',
  'Return JSON only. Do not wrap in markdown code fences.',
  'Output format:',
  '{"entries":[{"source":"Harry Potter","target":"哈利·波特","kind":"person"}]}',
  '',
  '### Opening excerpt',
  sample,
].join('\n')
