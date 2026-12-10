import type { IFileParser, Nav, NavPoint, TextFormatOptions } from '@foxycape/core/kernal'
import { containValues } from '@foxycape/core/kernal/common/array'
import { parseNumber } from '@foxycape/core/kernal/common/number'
import { formatText, isNullOrWhiteSpace } from '@foxycape/core/kernal/common/text'
import type { ITextDocument } from '@foxycape/core/kernal/ITextDocument'
import { splitText } from '@foxycape/core/kernal/services/text/splitter'
import { yieldToMain } from '@foxycape/core/kernal/web/scheduler'
import type {
  ITextBuilder,
  NavPointSection,
  SingleNavPointSection,
  SpineTextFormatOptions,
  SpineTextResult,
} from './ITextBuilder'
import { createSpineTextResult } from './ITextBuilder'
import type { ISpineTextsFileStore } from './ISpineTextsFileStore'

const POSITION_START = '['
const POSITION_END = ']'

export abstract class BaseTextBuilder implements ITextBuilder {
  private flattingNavPoints: NavPoint[] = []
  private spineCacheKey = ''
  private rawSpineTexts?: SpineTextResult[]
  private rawSpineTextsInflight?: Promise<SpineTextResult[]>

  constructor(
    public readonly fileParser: IFileParser,
    private readonly spineTextsFileStore?: ISpineTextsFileStore,
  ) {}

  setSpineCacheKey = async (simpleId?: string) => {
    const next = simpleId?.trim() ?? ''
    if (this.spineCacheKey === next) {
      return
    }
    if (this.spineCacheKey && next && this.spineCacheKey !== next) {
      this.rawSpineTexts = undefined
      this.rawSpineTextsInflight = undefined
    }
    this.spineCacheKey = next
    if (next && this.rawSpineTexts) {
      await this.spineTextsFileStore?.save(next, this.rawSpineTexts)
    }
  }

  abstract getNavPointText(
    startNavPoint: NavPoint,
    endNavPoint?: NavPoint | null,
    options?: TextFormatOptions,
  ): Promise<NavPointSection>

  abstract getSingleNavPointText(
    navPoint: NavPoint,
    options?: TextFormatOptions,
  ): Promise<SingleNavPointSection>

  async getNavPointTexts(
    options?: TextFormatOptions,
    extractingCallback?: (total: number, index: number, navPointText: NavPointSection) => Promise<void>,
  ): Promise<NavPointSection[]> {
    const nav = await this.fileParser.getNav()
    if (!nav?.navPoints?.length) {
      return []
    }
    const topNavPoints = this.findTopNavPoints(nav)
    const total = this.countTocNavPointSections(topNavPoints)
    return this.buildNestedNavPointSections(topNavPoints, options, extractingCallback, total, { index: 0 })
  }

  async getSpineTexts(
    options?: TextFormatOptions,
    extractingCallback?: (total: number, index: number, url: string, text: string) => Promise<void>,
  ): Promise<SpineTextResult[]> {
    const raw = await this.ensureRawSpineTexts(extractingCallback)
    return raw.map((item) => toFormattedSpineText(item, options))
  }

  async getSpineText(url: string, options?: TextFormatOptions): Promise<SpineTextResult> {
    const raw = await this.ensureRawSpineTexts()
    const parsed = parseNumber(url, -1, 'parseInt')
    const fileIndex = parsed === -1 ? raw.findIndex((item) => item.url === url) : parsed
    const item = raw[fileIndex]
    if (!item) {
      const textDocuments = await this.fileParser.getTextDocuments()
      const textDocument = textDocuments[fileIndex]
      const text = await textDocument.getPlaintext()
      return toFormattedSpineText(createSpineTextResult(textDocument.url, text, fileIndex), options)
    }
    return toFormattedSpineText(item, options)
  }

  async getPartialSpineText(
    startFileIndex: number,
    startTextOffset: number,
    endFileIndex: number,
    endTextOffset: number,
    options?: SpineTextFormatOptions,
  ): Promise<string> {
    const raw = await this.ensureRawSpineTexts()
    const count = raw.length
    if (count === 0) {
      return ''
    }
    const startIndex = Math.max(0, Math.min(Math.floor(startFileIndex), count - 1))
    const endIndex = Math.max(0, Math.min(Math.floor(endFileIndex), count - 1))
    if (startIndex > endIndex) {
      return ''
    }

    if (options?.appendTextLocation) {
      const parts: string[] = []
      for (let i = startIndex; i <= endIndex; i++) {
        const plain = applyConvertLfToWhitespace(raw[i].text, options.convertLFToWhitespace)
        const sliced = sliceSpineChunk(plain, i, startIndex, endIndex, startTextOffset, endTextOffset)
        if (!sliced.chunk) {
          continue
        }
        const segments = splitText(sliced.chunk, { preferCTRL: true, minChars: 10 })
        const fileLines: string[] = []
        for (const segment of segments) {
          segment.text =
            formatText(segment.text?.trim(), {
              removeCJWhitespace: true,
              removeConsecutiveBlankLine: true,
              removeConsecutiveWhitespaceCharacters: true,
              combineLines: true,
              convertEOLToCRLF: true,
            }) ?? ''
          const absOffset = sliced.baseOffset + segment.offset
          fileLines.push(
            `${segment.text.trim()}${POSITION_START}f${i}-${absOffset}-${absOffset + segment.length}${POSITION_END}`,
          )
        }
        if (fileLines.length > 0) {
          parts.push(fileLines.join('\n'))
        }
      }
      return parts.join('\n')
    }

    const parts: string[] = []
    for (let i = startIndex; i <= endIndex; i++) {
      const plain = applyConvertLfToWhitespace(raw[i].text, options?.convertLFToWhitespace)
      parts.push(sliceSpineChunk(plain, i, startIndex, endIndex, startTextOffset, endTextOffset).chunk)
    }
    const text = parts.join(options ? '\n' : '')
    return options ? applyCachedTextFormat(text, options) : text
  }

  private ensureRawSpineTexts = async (
    extractingCallback?: (total: number, index: number, url: string, text: string) => Promise<void>,
  ): Promise<SpineTextResult[]> => {
    if (this.rawSpineTexts) {
      await notifySpineExtracted(this.rawSpineTexts, extractingCallback)
      return this.rawSpineTexts
    }
    if (this.rawSpineTextsInflight) {
      const texts = await this.rawSpineTextsInflight
      await notifySpineExtracted(texts, extractingCallback)
      return texts
    }
    this.rawSpineTextsInflight = this.loadOrExtractRawSpineTexts(extractingCallback)
    try {
      this.rawSpineTexts = await this.rawSpineTextsInflight
      return this.rawSpineTexts
    } finally {
      this.rawSpineTextsInflight = undefined
    }
  }

  private loadOrExtractRawSpineTexts = async (
    extractingCallback?: (total: number, index: number, url: string, text: string) => Promise<void>,
  ): Promise<SpineTextResult[]> => {
    const textDocuments = await this.fileParser.getTextDocuments()
    const expectedUrls = textDocuments.map((item) => item.url)
    const cached = await this.spineTextsFileStore?.load(this.spineCacheKey, expectedUrls)
    if (cached) {
      await notifySpineExtracted(cached, extractingCallback)
      return cached
    }
    const texts: SpineTextResult[] = []
    const total = textDocuments.length
    let index = 0
    for (const textDocument of textDocuments) {
      const text = await textDocument.getPlaintext()
      const breaks = await this.collectSpineBreaks(textDocument)
      texts.push(createSpineTextResult(textDocument.url, text, index, breaks))
      await extractingCallback?.(total, index, textDocument.url, text)
      await yieldToMain()
      index++
    }
    void this.spineTextsFileStore?.save(this.spineCacheKey, texts)
    return texts
  }

  protected collectSpineBreaks = async (
    _textDocument: ITextDocument,
  ): Promise<number[] | undefined> => undefined

  protected findTopNavPoints = (nav: Nav) => {
    let navPoints = nav.navPoints
    while (navPoints.length === 1) {
      navPoints = navPoints[0].children
    }
    return navPoints
  }

  protected findNextSiblingNavPoint = (nav: Nav, currentNavPoint: NavPoint): NavPoint | null => {
    const sibling = this.findNextSiblingNavPointInNavpoints(nav.navPoints, currentNavPoint.key)
    if (sibling) {
      return sibling
    }
    this.ensureFlattenNavPoints(nav.navPoints)
    if (this.flattingNavPoints.length === 0) {
      return null
    }
    let minNavPoint = currentNavPoint
    while (minNavPoint.children?.length) {
      minNavPoint = minNavPoint.children[minNavPoint.children.length - 1]
    }
    let index = this.flattingNavPoints.findIndex((item) => item === minNavPoint)
    if (index < 0) {
      index = this.flattingNavPoints.findIndex((item) => !!minNavPoint.url && item.url === minNavPoint.url)
    }
    if (index < 0 || index >= this.flattingNavPoints.length - 1) {
      return null
    }
    return this.flattingNavPoints[index + 1]
  }

  protected findFirstDescendantWithContentNavPoint = (navPoint: NavPoint): NavPoint | null => {
    if (!containValues(navPoint.children)) {
      return null
    }
    for (const child of navPoint.children) {
      if (!isNullOrWhiteSpace(child.url) || child.startPageNumber > 0) {
        return child
      }
      const deeper = this.findFirstDescendantWithContentNavPoint(child)
      if (deeper) {
        return deeper
      }
    }
    return null
  }

  protected pickEarlierNavPointInTocOrder = (
    nav: Nav,
    first: NavPoint | null,
    second: NavPoint | null,
  ): NavPoint | null => {
    if (!first) {
      return second ?? null
    }
    if (!second) {
      return first
    }
    this.ensureFlattenNavPoints(nav.navPoints)
    const firstIndex = this.getNavPointIndexInFlattenList(first)
    const secondIndex = this.getNavPointIndexInFlattenList(second)
    if (firstIndex < 0 && secondIndex < 0) {
      return first
    }
    if (firstIndex < 0) {
      return second
    }
    if (secondIndex < 0) {
      return first
    }
    return firstIndex <= secondIndex ? first : second
  }

  private getNavPointIndexInFlattenList = (navPoint: NavPoint): number => {
    const exact = this.flattingNavPoints.findIndex((item) => item === navPoint)
    if (exact >= 0) {
      return exact
    }
    return this.flattingNavPoints.findIndex((item) => !!navPoint.url && item.url === navPoint.url)
  }

  private findNextSiblingNavPointInNavpoints = (
    navPoints: NavPoint[] | undefined,
    key: string,
  ): NavPoint | null => {
    if (!navPoints) {
      return null
    }
    const index = navPoints.findIndex((item) => item.key === key)
    if (index >= 0) {
      return navPoints[index + 1] ?? null
    }
    for (const navPoint of navPoints) {
      const nested = this.findNextSiblingNavPointInNavpoints(navPoint.children, key)
      if (nested) {
        return nested
      }
    }
    return null
  }

  private ensureFlattenNavPoints = (navPoints: NavPoint[] | undefined) => {
    if (this.flattingNavPoints.length === 0 && (navPoints?.length ?? 0) > 0) {
      this.flattingNavPoints = this.flattenNavPoints(navPoints ?? [])
    }
  }

  protected flattenNavPoints = (navPoints: NavPoint[]): NavPoint[] => {
    const flattened: NavPoint[] = []
    for (const navPoint of navPoints) {
      if (!isNullOrWhiteSpace(navPoint.url) || navPoint.startPageNumber > 0) {
        flattened.push(navPoint)
      }
      if (containValues(navPoint.children)) {
        flattened.push(...this.flattenNavPoints(navPoint.children))
      }
    }
    return flattened
  }

  protected countTocNavPointSections = (navPoints: NavPoint[] | undefined): number => {
    if (!navPoints?.length) {
      return 0
    }
    let total = 0
    for (const point of navPoints) {
      const childCount = this.countTocNavPointSections(point.children)
      const hasContent = !isNullOrWhiteSpace(point.url) || point.startPageNumber > 0
      if (hasContent || childCount > 0) {
        total += 1 + childCount
      }
    }
    return total
  }

  protected buildNestedNavPointSections = async (
    navPoints: NavPoint[] | undefined,
    options: TextFormatOptions | undefined,
    extractingCallback:
      | ((total: number, index: number, navPointText: NavPointSection) => Promise<void>)
      | undefined,
    total: number,
    state: { index: number },
  ): Promise<NavPointSection[]> => {
    if (!navPoints?.length) {
      return []
    }
    const sections: NavPointSection[] = []
    for (const navPoint of navPoints) {
      const children = containValues(navPoint.children)
        ? await this.buildNestedNavPointSections(navPoint.children, options, extractingCallback, total, state)
        : []
      const hasContent = !isNullOrWhiteSpace(navPoint.url) || navPoint.startPageNumber > 0
      if (!hasContent && children.length === 0) {
        continue
      }
      const section: NavPointSection = hasContent
        ? await this.getNavPointText(navPoint, null, options)
        : { text: '', startNavPonit: navPoint }
      if (children.length > 0) {
        section.children = children
      }
      sections.push(section)
      await extractingCallback?.(total, state.index, section)
      state.index++
    }
    return sections
  }
}

const applyConvertLfToWhitespace = (text: string, enabled?: boolean) =>
  enabled ? text.replace(/\r\n|\n|\r/g, ' ') : text

const applyCachedTextFormat = (text: string, options?: TextFormatOptions) => {
  if (!options) {
    return text
  }
  let next = applyConvertLfToWhitespace(text, options.convertLFToWhitespace)
  if (options.convertEOLToCRLF) {
    next = next.replace(/\r\n|\n|\r/g, '\r\n')
  }
  return formatText(next, options)
}

const toFormattedSpineText = (item: SpineTextResult, options?: TextFormatOptions): SpineTextResult => {
  if (!options) {
    return item
  }
  return createSpineTextResult(item.url, applyCachedTextFormat(item.text, options), item.fileIndex)
}

const notifySpineExtracted = async (
  texts: SpineTextResult[],
  extractingCallback?: (total: number, index: number, url: string, text: string) => Promise<void>,
) => {
  if (!extractingCallback) {
    return
  }
  const total = texts.length
  for (let index = 0; index < texts.length; index++) {
    const item = texts[index]
    await extractingCallback(total, index, item.url, item.text)
    await yieldToMain()
  }
}

const sliceSpineChunk = (
  plain: string,
  fileIndex: number,
  startIndex: number,
  endIndex: number,
  startTextOffset: number,
  endTextOffset: number,
): { chunk: string; baseOffset: number } => {
  const length = plain.length
  if (fileIndex === startIndex && fileIndex === endIndex) {
    const start = Math.max(0, Math.min(startTextOffset, length))
    const end = Math.max(start, Math.min(endTextOffset, length))
    return { chunk: plain.slice(start, end), baseOffset: start }
  }
  if (fileIndex === startIndex) {
    const start = Math.max(0, Math.min(startTextOffset, length))
    return { chunk: plain.slice(start), baseOffset: start }
  }
  if (fileIndex === endIndex) {
    const end = Math.max(0, Math.min(endTextOffset, length))
    return { chunk: plain.slice(0, end), baseOffset: 0 }
  }
  return { chunk: plain, baseOffset: 0 }
}
