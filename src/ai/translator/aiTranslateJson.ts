import { JSONParser } from '@streamparser/json'
import type { TranslateProgressItem } from '@/services/translator/ITranslator'

export type AiTranslateOutputItem = {
  id: number
  tgt: string
}

export type AiTranslateResponse = {
  outputs: AiTranslateOutputItem[]
}

const coerceId = (raw: unknown): number | null => {
  if (raw == null) {
    return null
  }
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw
  }
  const id = Number(raw)
  return Number.isFinite(id) ? id : null
}

const readOutputItem = (value: unknown): AiTranslateOutputItem | null => {
  if (!value || typeof value !== 'object') {
    return null
  }
  const rec = value as Record<string, unknown>
  if (typeof rec.tgt !== 'string') {
    return null
  }
  const id = coerceId(rec.id)
  if (id == null) {
    return null
  }
  return { id, tgt: rec.tgt }
}

export const normalizeAiTranslateOutputs = (raw: unknown): AiTranslateOutputItem[] | null => {
  if (!raw || typeof raw !== 'object') {
    return null
  }
  const outputs = (raw as { outputs?: unknown }).outputs
  if (!Array.isArray(outputs)) {
    return null
  }
  const items: AiTranslateOutputItem[] = []
  for (const item of outputs) {
    const parsed = readOutputItem(item)
    if (parsed) {
      items.push(parsed)
    }
  }
  return items
}

const tryParseJson = (value: string): unknown => {
  try {
    return JSON.parse(value)
  } catch {
    return undefined
  }
}

/**
 * Parse `{"outputs":[{id,tgt},...]}` from a model response.
 * Accepts markdown fences and leading/trailing noise around the JSON object.
 */
export const parseAiTranslateResponse = (content: string): AiTranslateResponse | null => {
  let jsonStr = content?.trim() ?? ''
  if (!jsonStr) {
    return null
  }

  const codeBlockMatch = jsonStr.match(/```(?:json)?\s*([\s\S]*?)```/)
  if (codeBlockMatch) {
    jsonStr = codeBlockMatch[1].trim()
  }

  let parsed: unknown = tryParseJson(jsonStr)
  if (parsed === undefined) {
    const start = jsonStr.indexOf('{')
    const end = jsonStr.lastIndexOf('}')
    if (start >= 0 && end > start) {
      parsed = tryParseJson(jsonStr.slice(start, end + 1))
    }
  }
  if (parsed === undefined) {
    return null
  }

  const outputs = normalizeAiTranslateOutputs(parsed)
  if (!outputs) {
    return null
  }
  return { outputs }
}

/**
 * Map parsed `{id,tgt}` items back onto the expected source ids.
 * Duplicate or missing ids throw; extra ids are ignored.
 */
export const assembleOutputsById = (
  expectedIds: number[],
  items: AiTranslateOutputItem[],
): Map<number, string> => {
  const byId = new Map<number, string>()
  for (const item of items) {
    if (byId.has(item.id)) {
      throw new Error(`Duplicate translation id: ${item.id}`)
    }
    byId.set(item.id, item.tgt)
  }
  const missing = expectedIds.filter((id) => !byId.has(id))
  if (missing.length) {
    throw new Error(
      `Translation count mismatch: expected ids [${expectedIds.join(',')}], missing [${missing.join(',')}]`,
    )
  }
  return byId
}

/**
 * Stream-parse `{"outputs":[{id,tgt},...]}` and report progress as
 * completed items / target (0–1). Recovers by replaying the full buffer if a chunk is invalid.
 */
export const createTranslationOutputsStreamProgress = (
  onProgress: (p: number, item?: TranslateProgressItem) => void,
  target: number,
) => {
  const collected = new Map<number, string>()
  let fed = 0
  let lastReportedP = -1
  let parser: JSONParser
  const denom = target > 0 ? target : 1

  const report = (item?: TranslateProgressItem) => {
    const p = Math.min(1, collected.size / denom)
    if (item || p !== lastReportedP) {
      lastReportedP = p
      onProgress(p, item)
    }
  }

  const attachParser = () => {
    parser = new JSONParser({ paths: ['$.outputs.*'], emitPartialValues: true })
    parser.onValue = (info: { partial?: boolean; value?: unknown }) => {
      if (info.partial) {
        return
      }
      const item = readOutputItem(info.value)
      if (!item) {
        return
      }
      if (!collected.has(item.id)) {
        collected.set(item.id, item.tgt)
        report({ index: item.id, translatedContent: item.tgt })
      }
    }
  }

  const recoverAndFeed = (full: string, done: boolean) => {
    collected.clear()
    lastReportedP = -1
    fed = 0
    attachParser()
    try {
      if (full.length > 0) {
        parser.write(full)
        fed = full.length
      }
      if (done) {
        parser.end()
      }
    } catch {
      fed = 0
    }
  }

  attachParser()

  const feed = (full: string, done: boolean) => {
    try {
      if (full.length > fed) {
        parser.write(full.slice(fed))
        fed = full.length
      }
      if (done) {
        parser.end()
      }
    } catch {
      recoverAndFeed(full, done)
    }
  }

  const getOutputs = (): AiTranslateOutputItem[] =>
    [...collected.entries()].map(([id, tgt]) => ({ id, tgt }))

  return { feed, getOutputs }
}
