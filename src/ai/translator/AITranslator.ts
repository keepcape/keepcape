import { Language } from '@foxycape/core/kernal'
import { formatText } from '@foxycape/core/kernal/common/text'
import { getRandomId } from '@foxycape/core/kernal/common/uuid'
import {
  AiPlatformName,
  type ITranslator,
  TranslateInput,
  type TranslateOptions,
  TranslateResult,
  type TranslateProgressCallback,
  throwIfTranslateAborted,
} from '@/services/translator/ITranslator'
import type { ILlmClient, ILlmModelProvider, LlmCompleteCallbacks, LlmCompleteRequest } from '../llm'
import {
  assembleOutputsById,
  createTranslationOutputsStreamProgress,
  parseAiTranslateResponse,
  type AiTranslateOutputItem,
} from './aiTranslateJson'

/** Max ratio of empty translation outputs allowed for per-node retry */
const EMPTY_TRANSLATION_RETRY_RATIO = 0.1

type TranslateSlot = {
  index: number
  src: string
}

export type AITranslatorDeps = {
  client: ILlmClient
  modelProvider: ILlmModelProvider
  languages: Pick<ITranslator, 'getLanguages' | 'getLanguage'>
}

/**
 * AI translator: sends a JSON array of `{id, src}` segments to an LLM and
 * reconstructs a 1:1 `TranslateResult` by original index.
 */
export class AITranslator implements ITranslator {
  constructor(private readonly deps: AITranslatorDeps) {}

  get type(): string {
    return AiPlatformName
  }

  async initialize(): Promise<void> {
    // No-op
  }

  async translateTo(
    input: TranslateInput,
    options?: TranslateOptions,
    progressCallback?: TranslateProgressCallback,
    abortController?: AbortController,
  ): Promise<TranslateResult> {
    return await this.translate(input?.to, input?.texts, options, progressCallback, abortController)
  }

  async translate(
    to: string,
    texts: string[],
    options?: TranslateOptions,
    progressCallback?: TranslateProgressCallback,
    abortController?: AbortController,
  ): Promise<TranslateResult> {
    return await this.internalTranslate(to, texts, options, progressCallback, abortController)
  }

  private async internalTranslate(
    to: string,
    texts: string[],
    options?: TranslateOptions,
    progressCallback?: TranslateProgressCallback,
    abortController?: AbortController,
    allowEmptyRetry = true,
  ): Promise<TranslateResult> {
    throwIfTranslateAborted(abortController)

    const sources = texts ?? []
    const result = new TranslateResult()
    result.type = AiPlatformName
    result.outputs = []

    const slots: TranslateSlot[] = []
    for (let i = 0; i < sources.length; i++) {
      const trimmed = sources[i]?.trim() ?? ''
      const src = !trimmed
        ? ''
        : options?.reserveBlankLine
          ? trimmed
          : (formatText(trimmed, { removeConsecutiveBlankLine: true }) ?? '')
      result.outputs.push({
        translatedContent: '',
        characterCount: src.length,
      })
      if (src.trim()) {
        slots.push({ index: i, src })
      }
    }

    if (!slots.length) {
      progressCallback?.(1)
      return result
    }

    throwIfTranslateAborted(abortController)

    let platformId = options?.platformId || ''
    let model = options?.model || ''
    if (!platformId || !model) {
      const inuse = await this.deps.modelProvider.getInuseModel()
      platformId = platformId || inuse.platformId
      model = model || inuse.model
    }

    const targetLang = await this.getLanguage(to)
    const stream = !!progressCallback

    const request: LlmCompleteRequest = {
      taskId: getRandomId(),
      platformId,
      model,
      purpose: 'translate',
      responseLanguage: to,
      quality: options?.quality,
      signal: abortController?.signal,
      messages: [
        {
          role: 'system',
          content: this.buildSystemPrompt(
            targetLang,
            options?.translationHint,
            options?.translationGlossary,
          ),
        },
        { role: 'user', content: this.buildUserPrompt(slots) },
      ],
      body: {
        stream,
        response_format: { type: 'json_object' },
        max_completion_tokens: options?.max_completion_tokens ?? 8000,
        ...(options?.quality === 'low' ? { enable_thinking: false }:{}),
      },
    }

    let getStreamOutputs: (() => AiTranslateOutputItem[]) | undefined
    let callbacks: LlmCompleteCallbacks | undefined
    if (progressCallback) {
      const { feed, getOutputs } = createTranslationOutputsStreamProgress(
        progressCallback,
        slots.length,
      )
      getStreamOutputs = getOutputs
      callbacks = {
        onChunk: async (event) => {
          feed(event.content ?? '', event.done === true)
        },
      }
    }

    try {
      progressCallback?.(0)
      const aiResult = await this.deps.client.complete(request, callbacks)

      if (!aiResult?.success || !aiResult?.content) {
        throw new Error(aiResult?.content ?? 'AI translation failed')
      }

      const parsed = parseAiTranslateResponse(aiResult.content)
      const streamed = getStreamOutputs?.() ?? []
      const items = parsed?.outputs ?? (streamed.length ? streamed : null)
      if (!items) {
        throw new Error('Failed to parse AI response format')
      }

      const expectedIds = slots.map((slot) => slot.index)
      const byId = assembleOutputsById(expectedIds, items)
      for (const slot of slots) {
        result.outputs[slot.index] = {
          translatedContent: byId.get(slot.index)?.trim() ?? '',
          characterCount: slot.src.length,
        }
      }

      result.platformId = platformId
      result.model = model

      const emptyIndices = slots
        .map((slot) => slot.index)
        .filter((index) => !result.outputs[index]?.translatedContent?.trim())
      const emptyRatio = emptyIndices.length / slots.length
      if (allowEmptyRetry && emptyRatio > 0 && emptyRatio <= EMPTY_TRANSLATION_RETRY_RATIO) {
        const retryTexts = emptyIndices.map((i) => sources[i])
        const retryResult = await this.internalTranslate(
          to,
          retryTexts,
          options,
          undefined,
          abortController,
          false,
        )
        for (let j = 0; j < retryResult.outputs.length; j++) {
          result.outputs[emptyIndices[j]] = retryResult.outputs[j]
        }
      }

      const stillEmpty = slots.some(
        (slot) => !result.outputs[slot.index]?.translatedContent?.trim(),
      )
      if (stillEmpty) {
        throw new Error('Translation has empty outputs.')
      }
      return result
    } finally {
      if (!abortController?.signal.aborted) {
        progressCallback?.(1)
      }
    }
  }

  private buildSystemPrompt = (
    targetLang: Language,
    translationHint?: string,
    translationGlossary?: string,
  ): string => {
    const lines = [
      'You are a professional localization translation engine and a specialized JSON translation API.',
      `Translate each JSON \`items\` entry into ${targetLang.title} (${targetLang.code}).`,
      'Output ONLY one minified single-line valid JSON object (no markdown, no code fences, no pretty-print or extra whitespace outside string values).',
    ]
    const glossaryBlock = translationGlossary?.trim()
    if (glossaryBlock) {
      lines.push('### Locked terminology (HARD CONSTRAINT)', glossaryBlock)
    }
    const hintBlock = translationHint?.trim()
    if (hintBlock) {
      lines.push('### Context and Tone', hintBlock)
    }
    lines.push(
      '### Strict Constraints (CRITICAL)',
      '1. **1:1 Mapping (No Merging):** The input contains multiple independent text segments, each with a unique `id`. You MUST translate each segment independently. **NEVER** merge adjacent sentences or items.',
      '2. **Output Format:** You must strictly follow the provided JSON format. The output MUST contain all `id`s present in the input. Do not drop any items. **Emit one single-line minified JSON object:** no line breaks, no indentation, and no extra spaces outside string values (i.e. compact JSON like `{"outputs":[{"id":0,"tgt":"..."}]}`) to minimize tokens. Do not pretty-print.',
      "3. **Pure Translation:** Provide natural and fluent translations (elegant paraphrasing is highly encouraged for literary contexts). However, you are **STRICTLY FORBIDDEN** from adding any translator's notes, parenthetical explanations, or extra commentary to the output.",
      "4. **Quotes and Punctuation:** If the source text contains dialogue double quotes, the translated text MUST retain standard double quotes appropriate for the target language (e.g., full-width “ ” for Chinese). **NEVER** downgrade or replace double quotes with single quotes (' ' or ‘ ’) just to bypass JSON escaping.",
      '5. Unless necessary, the translated content must not contain mixed languages.',
      '6. **Inline placeholders:** Source items may contain XML-like placeholders `<xN>...</xN>` (for example `<x0>here</x0>`). Keep every placeholder tag and its numeric id exactly as-is. Translate only the human-readable text inside and around them. Do not add, remove, rename, or renumber placeholders. You MAY move a whole `<xN>...</xN>` span to match the target-language word order.',
      '### Few-Shot Example',
      'Input:',
      `{"items": [{"id": 0, "src": "Hello"}, {"id": 1, "src": "Click <x0>here</x0> now"}, {"id": 2, "src": "\\"Wait!\\" she cried."}]}`,
      'Output (minified single line — follow this style):',
      `{"outputs":[{"id":0,"tgt":"你好"},{"id":1,"tgt":"现在点击<x0>这里</x0>"},{"id":2,"tgt":"“等一下！”她喊道。"}]}`,
    )
    return lines.join('\n')
  }

  private buildUserPrompt = (slots: TranslateSlot[]): string =>
    JSON.stringify({
      items: slots.map((slot) => ({ id: slot.index, src: slot.src })),
    })

  async getLanguages(code: string): Promise<Language[]> {
    return await this.deps.languages.getLanguages(code)
  }

  async getLanguage(code: string, languages?: Language[]): Promise<Language> {
    return await this.deps.languages.getLanguage(code, languages)
  }
}
