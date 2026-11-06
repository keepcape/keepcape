import { getDocumentBody } from '@foxycape/core/kernal/html/finder'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { IHtmlRenderer } from '@foxycape/core/mediaTypes/html/renderer/IHtmlRenderer'
import { resolveFlowSpineBreaks } from '@/mediaTypes/html/text/htmlSpineBreaks'
import {
  HtmlTtsTextProvider,
  type HtmlTtsTextProviderOptions,
} from '@/mediaTypes/html/text/HtmlTtsTextProvider'
import { createSpineTextResult } from '@/services/texts/ITextBuilder'
import type { TtsTextFetchOptions } from '@/services/tts/ITtsTextProvider'
import { SpeechLocation, type Utterance } from '@/services/tts/TtsSettings'
import { buildUtterancesFromSpine, resolveStartPosition } from '@/services/tts/providers/text/buildUtterances'
import {
  charOffsetsToRangeForScope,
  charOffsetsToRangesForScope,
  getTextForScope,
  getTextOffsetForScope,
} from './ignoreTags'
import {
  getFulltextTextScopeFromContext,
  resolveFulltextTextSourceFromContext,
  type FulltextCompatContext,
} from '@/fulltext-translate/compat/types'

export class FulltextHtmlTextProvider extends HtmlTtsTextProvider {
  constructor(
    renderer: IHtmlRenderer,
    options: HtmlTtsTextProviderOptions = {},
    private readonly fulltext: FulltextCompatContext,
  ) {
    super(renderer, options)
  }

  private scope = () => getFulltextTextScopeFromContext(this.fulltext)

  private shouldUseTranslationText = () =>
    resolveFulltextTextSourceFromContext(this.fulltext) === 'translation'

  protected override resolveRange = (doc: IHtmlDocument, start: number, end: number) => {
    const root = doc.getContentContainer()
    if (!root) {
      return null
    }
    return charOffsetsToRangeForScope(root, start, Math.max(0, end - start), this.scope())
  }

  protected override resolveRanges = (doc: IHtmlDocument, start: number, end: number) => {
    const root = doc.getContentContainer()
    if (!root) {
      return []
    }
    return charOffsetsToRangesForScope(root, start, Math.max(0, end - start), this.scope())
  }

  override async getTexts(position?: Utterance | SpeechLocation, options?: TtsTextFetchOptions) {
    const start = await this.resolveFulltextStart(position)
    const location = start ? new SpeechLocation(start.url, start.offset) : undefined
    if (!this.shouldUseTranslationText()) {
      return super.getTexts(location, {
        ...options,
        isGetTranslationText: false,
      })
    }
    return this.getTranslationTexts(location, {
      ...options,
      isGetTranslationText: true,
    })
  }

  private resolveFulltextStart = async (position?: Utterance | SpeechLocation) => {
    if (position instanceof SpeechLocation && typeof position.position === 'object' && position.position.element) {
      const doc = this.renderer.getDocument(position.url) as IHtmlDocument | undefined
      const root = doc?.getContentContainer() ?? (await doc?.getVirtualContentContainer(true))
      if (root) {
        return {
          url: position.url,
          offset: getTextOffsetForScope(
            root,
            position.position.element,
            position.position.offset ?? 0,
            this.scope(),
          ),
        }
      }
    }
    const resolved = resolveStartPosition(position)
    if (resolved) {
      return resolved
    }
    return this.resolveVisibleStartIgnoringTags()
  }

  private resolveVisibleStartIgnoringTags = async () => {
    const doc = this.renderer.getFirstVisibleDocument() as IHtmlDocument | undefined
    if (!doc) {
      return undefined
    }
    const root = doc.getContentContainer() ?? (await doc.getVirtualContentContainer(true))
    const body = getDocumentBody(root.ownerDocument) ?? root
    const visible = doc.getVisibleElements(true)
    const element = visible[0] ?? body
    if (!element) {
      return { url: doc.url, offset: 0 }
    }
    return {
      url: doc.url,
      offset: getTextOffsetForScope(body, element, 0, this.scope()),
    }
  }

  private getTranslationTexts = async (
    position?: Utterance | SpeechLocation,
    options?: TtsTextFetchOptions,
  ) => {
    const documents = this.renderer.getDocuments()
    const spines = []
    const scope = this.scope()
    for (let i = 0; i < documents.length; i++) {
      const doc = documents[i]
      const root = doc.getContentContainer() ?? (await doc.getVirtualContentContainer())
      const body = getDocumentBody(root.ownerDocument) ?? root
      const text = getTextForScope(body, scope)
      spines.push(createSpineTextResult(doc.url, text, i))
      await options?.extractingCallback?.(documents.length, i + 1, doc.url, text)
    }
    const start = resolveStartPosition(position) ?? { url: spines[0]?.url ?? '', offset: 0 }
    const utterances = await buildUtterancesFromSpine(spines, start, this.instanceId, {
      ...options,
      preferStructuralBreaks: true,
      resolveBreaks: resolveFlowSpineBreaks,
    })
    for (const utterance of utterances) {
      utterance.isTranslationText = true
    }
    return utterances
  }
}
