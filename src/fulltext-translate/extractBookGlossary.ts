import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import type { Reader } from '@foxycape/core/kernal'
import { getLlm } from '@/ai/llm'
import { getTextBuilder } from '@/services/texts'
import { EdgeMTPlatformName, throwIfTranslateAborted } from '@/services/translator/ITranslator'
import { getTranslator } from '@/services/translator/createTranslator'
import {
  buildGlossaryExtractPrompt,
  collectGlossarySample,
  loadBookGlossary,
  mergeExtractedEntries,
  parseExtractedGlossaryEntries,
  saveBookGlossary,
  type BookGlossary,
} from './glossary'

const extractInflight = new Map<string, Promise<BookGlossary>>()

export const extractBookGlossary = async (
  reader: Reader,
  simpleId: string,
  to: string,
  abortController?: AbortController,
): Promise<BookGlossary> => {
  const existing = await loadBookGlossary(simpleId, to)
  if (!simpleId || !to || existing.extracted) {
    return existing
  }
  const key = `${simpleId}:${to}`
  const inflight = extractInflight.get(key)
  if (inflight) {
    return inflight
  }
  const task = runExtract(reader, simpleId, to, abortController).finally(() => {
    extractInflight.delete(key)
  })
  extractInflight.set(key, task)
  return task
}

const runExtract = async (
  reader: Reader,
  simpleId: string,
  to: string,
  abortController?: AbortController,
): Promise<BookGlossary> => {
  const current = await loadBookGlossary(simpleId, to)
  if (current.extracted) {
    return current
  }
  throwIfTranslateAborted(abortController)
  const builder = await getTextBuilder(reader.getFileParser(), {
    simpleId: reader.context?.id,
  })
  const spines = await builder.getSpineTexts()
  const sample = collectGlossarySample(spines)
  if (!sample.trim()) {
    const empty = { ...current, extracted: true, revision: current.revision + 1 }
    await saveBookGlossary(empty)
    return empty
  }
  const edgeTranslator = await getTranslator(EdgeMTPlatformName)
  const targetLang = await edgeTranslator.getLanguage(to)
  const llm = await getLlm()
  const inuse = await llm.modelProvider.getInuseModel()
  throwIfTranslateAborted(abortController)
  const aiResult = await llm.client.complete({
    taskId: getRandomId(true),
    platformId: inuse.platformId,
    model: inuse.model,
    purpose: 'translate',
    responseLanguage: to,
    signal: abortController?.signal,
    messages: [
      {
        role: 'system',
        content: 'You extract a compact proper-name glossary. Output pure JSON only.',
      },
      {
        role: 'user',
        content: buildGlossaryExtractPrompt(sample, targetLang.title, targetLang.code),
      },
    ],
    body: {
      stream: false,
      response_format: { type: 'json_object' },
      enable_thinking: false,
    },
  })
  const extracted = parseExtractedGlossaryEntries(aiResult?.success ? aiResult.content : '')
  const next = mergeExtractedEntries(current, extracted)
  await saveBookGlossary(next)
  return next
}
