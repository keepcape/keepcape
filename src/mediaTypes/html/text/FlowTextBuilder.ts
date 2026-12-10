import type { IFileParser, NavPoint, TextFormatOptions } from '@foxycape/core/kernal'
import { formatText } from '@foxycape/core/kernal/common/text'
import { findLastNode, getDocumentBody } from '@foxycape/core/kernal/html/finder'
import { getPureTextContent, getTextBetweenNodes } from '@foxycape/core/kernal/html/text'
import type { ITextDocument } from '@foxycape/core/kernal/ITextDocument'
import type { IHtmlTextDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlTextDocument'
import { BaseTextBuilder } from '@/services/texts/BaseTextBuilder'
import type { ISpineTextsFileStore } from '@/services/texts/ISpineTextsFileStore'
import type { NavPointSection, SingleNavPointSection } from '@/services/texts/ITextBuilder'
import { collectSpineBreaksFromTextDocument } from './htmlSpineBreaks'

export class FlowTextBuilder extends BaseTextBuilder {
  private readonly formattedDocuments = new Map<string, Document>()

  constructor(fileParser: IFileParser, spineTextsFileStore?: ISpineTextsFileStore) {
    super(fileParser, spineTextsFileStore)
  }

  protected override collectSpineBreaks = async (
    textDocument: ITextDocument,
  ): Promise<number[] | undefined> => collectSpineBreaksFromTextDocument(textDocument)

  override getNavPointText = async (
    startNavPoint: NavPoint,
    endNavPoint?: NavPoint | null,
    options?: TextFormatOptions,
  ): Promise<NavPointSection> => {
    if (!startNavPoint) {
      return { text: '' }
    }
    const nav = await this.fileParser.getNav()
    if (!nav?.navPoints?.length) {
      return { text: '' }
    }
    const rangeEnd = endNavPoint ?? startNavPoint
    const siblingNavPoint = this.findNextSiblingNavPoint(nav, rangeEnd)
    return this.extractFlowNavPointRange(startNavPoint, siblingNavPoint, rangeEnd, options)
  }

  override getSingleNavPointText = async (
    navPoint: NavPoint,
    options?: TextFormatOptions,
  ): Promise<SingleNavPointSection> => {
    if (!navPoint) {
      return {}
    }
    const nav = await this.fileParser.getNav()
    if (!nav?.navPoints?.length) {
      return {}
    }
    const firstDescendant = this.findFirstDescendantWithContentNavPoint(navPoint)
    const nextSibling = this.findNextSiblingNavPoint(nav, navPoint)
    const boundary = this.pickEarlierNavPointInTocOrder(nav, firstDescendant, nextSibling)
    const section = await this.extractFlowNavPointRange(navPoint, boundary, navPoint, options)
    return {
      text: section.text,
      startFileIndex: section.startFileIndex,
      startTextOffset: section.startTextOffset,
      endFileIndex: section.endFileIndex,
      endTextOffset: section.endTextOffset,
    }
  }

  private extractFlowNavPointRange = async (
    startNavPoint: NavPoint,
    exclusiveEndNavPoint: NavPoint | null,
    endNavPointForMeta: NavPoint,
    options?: TextFormatOptions,
  ): Promise<NavPointSection> => {
    const startSpineFile = await this.fileParser.getSpineFile(startNavPoint.url)
    const spineFiles = await this.fileParser.getSpineFiles()
    const startSpineIndex = spineFiles.findIndex((item) => item === startSpineFile)
    if (!startSpineFile) {
      return { text: '', startNavPonit: startNavPoint, endNavPonit: endNavPointForMeta }
    }

    const startVirtualDocument = await this.getFormatDocument(startSpineFile.url)
    const startBody = getDocumentBody(startVirtualDocument)
    const startAnchor = getAnchor(startNavPoint.url)
    const startNode = startAnchor
      ? (startVirtualDocument.getElementById(startAnchor) ?? startBody.childNodes[0])
      : startBody.childNodes[0]
    const startBeforeText = await this.getPartialText(startVirtualDocument, null, startNode, options)
    const startSpineOffset = startBeforeText.length

    if (startSpineIndex < 0) {
      const start = getAnchor(startNavPoint.url)
      const endAnchor =
        exclusiveEndNavPoint &&
        startSpineFile === (await this.fileParser.getSpineFile(exclusiveEndNavPoint.url))
          ? getAnchor(exclusiveEndNavPoint.url)
          : null
      let partialText = exclusiveEndNavPoint
        ? await this.getPartialText(startVirtualDocument, start, endAnchor, options)
        : await this.getPartialText(startVirtualDocument, start, null, options)
      if (options) {
        partialText = formatText(partialText, options)
      }
      return {
        text: partialText,
        startNavPonit: startNavPoint,
        endNavPonit: exclusiveEndNavPoint ?? endNavPointForMeta,
        startFileIndex: startSpineIndex,
        startTextOffset: startSpineOffset,
      }
    }

    if (exclusiveEndNavPoint) {
      const nextSpineFile = await this.fileParser.getSpineFile(exclusiveEndNavPoint.url)
      if (!nextSpineFile) {
        const start = getAnchor(startNavPoint.url)
        let text = await this.getPartialText(startVirtualDocument, start, null, options)
        if (options) {
          text = formatText(text, options)
        }
        return {
          text,
          startNavPonit: startNavPoint,
          endNavPonit: exclusiveEndNavPoint,
          startFileIndex: startSpineIndex,
          startTextOffset: startSpineOffset,
        }
      }

      const nextSpineIndex = spineFiles.findIndex((item) => item === nextSpineFile)
      const sameFileEndAnchor =
        startSpineFile === nextSpineFile ? getAnchor(exclusiveEndNavPoint.url) : null
      const start = getAnchor(startNavPoint.url)
      let text = await this.getPartialText(startVirtualDocument, start, sameFileEndAnchor, options)
      let endSpineIndex: number
      let endSpineOffset: number

      if (startSpineIndex !== nextSpineIndex) {
        endSpineIndex = nextSpineIndex
        const endVirtualDocument = await this.getFormatDocument(nextSpineFile.url)
        const endBody = getDocumentBody(endVirtualDocument)
        const endAnchor = getAnchor(exclusiveEndNavPoint.url)
        const endNode = endAnchor
          ? (endVirtualDocument.getElementById(endAnchor) ?? endBody.childNodes[0])
          : endBody.childNodes[0]
        const nextText = await this.getPartialText(endVirtualDocument, null, endNode, options)
        endSpineOffset = nextText.length

        for (let i = startSpineIndex + 1; i < nextSpineIndex; i++) {
          const virtualDocument = await this.getFormatDocument(spineFiles[i].url)
          text +=
            (options ? '\n' : '') +
            getPureTextContent(getDocumentBody(virtualDocument), options?.convertLFToWhitespace)
        }
        if (nextText?.trim()) {
          text += (options ? '\n' : '') + nextText
        } else {
          const previousSpineIndex = endSpineIndex - 1
          if (previousSpineIndex >= 0 && previousSpineIndex >= startSpineIndex) {
            const virtualDocument = await this.getFormatDocument(spineFiles[previousSpineIndex].url)
            const previousText = getPureTextContent(
              getDocumentBody(virtualDocument),
              options?.convertLFToWhitespace,
            )
            endSpineOffset = previousText?.length ?? 0
            endSpineIndex = previousSpineIndex
          }
        }
      } else {
        endSpineIndex = startSpineIndex
        const endAnchor = getAnchor(exclusiveEndNavPoint.url)
        const endNode = endAnchor
          ? (startVirtualDocument.getElementById(endAnchor) ?? startBody.childNodes[0])
          : startBody.childNodes[0]
        const endBeforeText = await this.getPartialText(startVirtualDocument, null, endNode, options)
        endSpineOffset = endBeforeText.length
      }

      if (options) {
        text = formatText(text, options)
      }
      return {
        text,
        startNavPonit: startNavPoint,
        endNavPonit: exclusiveEndNavPoint,
        startFileIndex: startSpineIndex,
        startTextOffset: startSpineOffset,
        endFileIndex: endSpineIndex,
        endTextOffset: endSpineOffset,
      }
    }

    const start = getAnchor(startNavPoint.url)
    let text = await this.getPartialText(startVirtualDocument, start, null, options)
    for (let i = startSpineIndex + 1; i < spineFiles.length; i++) {
      const virtualDocument = await this.getFormatDocument(spineFiles[i].url)
      text +=
        (options ? '\n' : '') +
        getPureTextContent(getDocumentBody(virtualDocument), options?.convertLFToWhitespace)
    }

    const endSpineIndex = spineFiles.length - 1
    const endVirtualDocument = await this.getFormatDocument(spineFiles[endSpineIndex].url)
    const endFullText = getPureTextContent(
      getDocumentBody(endVirtualDocument),
      options?.convertLFToWhitespace,
    )
    if (options) {
      text = formatText(text, options)
    }
    return {
      text,
      startNavPonit: startNavPoint,
      endNavPonit: endNavPointForMeta,
      startFileIndex: startSpineIndex,
      startTextOffset: startSpineOffset,
      endFileIndex: endSpineIndex,
      endTextOffset: endFullText?.length ?? 0,
    }
  }

  private getPartialText = async (
    doc: Document,
    start: Node | string | null,
    end: Node | string | null,
    options?: TextFormatOptions,
  ) => {
    const body = getDocumentBody(doc)
    if (body.childNodes.length === 0) {
      return ''
    }
    const startNode =
      start == null || start === ''
        ? body.childNodes[0]
        : typeof start === 'string'
          ? (doc.getElementById(start) ?? body.childNodes[0])
          : start
    const endNode =
      end == null || end === ''
        ? findLastNode(body)
        : typeof end === 'string'
          ? (doc.getElementById(end) ?? findLastNode(body))
          : end
    return getTextBetweenNodes(
      startNode,
      endNode,
      false,
      true,
      options?.convertLFToWhitespace ?? false,
    )
  }

  private getFormatDocument = async (url: string): Promise<Document> => {
    const cached = this.formattedDocuments.get(url)
    if (cached) {
      return cached
    }
    const textDocument = (await this.fileParser.getTextDocument(url)) as IHtmlTextDocument
    const virtualDocument = await textDocument.getFormattedDocument()
    this.formattedDocuments.set(url, virtualDocument)
    return virtualDocument
  }
}

const getAnchor = (url: string) => {
  if (!url) {
    return null
  }
  const index = url.indexOf('#')
  return index >= 0 ? url.substring(index + 1) : null
}
