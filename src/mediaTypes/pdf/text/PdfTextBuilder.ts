import type { IFileParser, Nav, NavPoint, TextFormatOptions } from '@foxycape/core/kernal'
import { removeCJCharWhitespace } from '@foxycape/core/kernal/common/text'
import { BaseTextBuilder } from '@/services/texts/BaseTextBuilder'
import type { ISpineTextsFileStore } from '@/services/texts/ISpineTextsFileStore'
import type { NavPointSection, SingleNavPointSection } from '@/services/texts/ITextBuilder'

export class PdfTextBuilder extends BaseTextBuilder {
  constructor(fileParser: IFileParser, spineTextsFileStore?: ISpineTextsFileStore) {
    super(fileParser, spineTextsFileStore)
  }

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
    return this.extractPdfNavPointRange(nav, startNavPoint, siblingNavPoint, options)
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
    const section = await this.extractPdfNavPointRange(nav, navPoint, boundary, options)
    return {
      text: section.text,
      startFileIndex: section.startFileIndex,
      startTextOffset: section.startTextOffset,
      endFileIndex: section.endFileIndex,
      endTextOffset: section.endTextOffset,
    }
  }

  private extractPdfNavPointRange = async (
    nav: Nav,
    startNavPoint: NavPoint,
    exclusiveEndSibling: NavPoint | null,
    options?: TextFormatOptions,
  ): Promise<NavPointSection> => {
    const spineFiles = await this.fileParser.getSpineFiles()
    const startSpineIndex = startNavPoint.startPageNumber > 0 ? startNavPoint.startPageNumber - 1 : 0
    let shouldContainEndPointText = false
    let endNavPoint: NavPoint
    if (exclusiveEndSibling) {
      endNavPoint = exclusiveEndSibling
    } else {
      const topNavPoints = this.findTopNavPoints(nav)
      endNavPoint = topNavPoints.length > 0 ? topNavPoints[topNavPoints.length - 1] : startNavPoint
      shouldContainEndPointText = true
    }

    const endSpineIndex =
      endNavPoint.startPageNumber > 0 ? endNavPoint.startPageNumber - 1 : spineFiles.length - 1
    const startDocument = await this.fileParser.getTextDocument(startNavPoint.url)
    const originStartPageText = await startDocument?.getPlaintext(options)
    const originEndNavPointTitle = endNavPoint.title
    const startPageText = removeCJCharWhitespace(originStartPageText)
    const startNavPointTitle = removeCJCharWhitespace(startNavPoint.title)
    const endNavPointTitle = removeCJCharWhitespace(endNavPoint.title)

    let startSpineOffset = 0
    const startPositionInProcessed = startPageText?.indexOf(startNavPointTitle) ?? -1
    if (originStartPageText) {
      const originStartPos = originStartPageText.indexOf(startNavPoint.title)
      if (originStartPos >= 0) {
        startSpineOffset = originStartPos
      } else if (startPositionInProcessed >= 0) {
        startSpineOffset = Math.min(startPositionInProcessed, originStartPageText.length)
      }
    }

    let endPosition = -1
    if (startNavPoint.url === endNavPoint.url) {
      endPosition = startPageText?.lastIndexOf(endNavPointTitle) ?? -1
    }
    const hasSliceEnd = endPosition >= 0 && endPosition > startPositionInProcessed
    let text = ''
    if (startPositionInProcessed >= 0) {
      if (hasSliceEnd) {
        text += startPageText.substring(startPositionInProcessed, endPosition)
      } else if (endPosition >= 0 && endPosition <= startPositionInProcessed) {
        text += ''
      } else {
        text += startPageText.substring(startPositionInProcessed)
      }
    } else if (endPosition >= 0) {
      text += startPageText.substring(0, endPosition)
    } else {
      text += startPageText ?? ''
    }

    const middleCount = Math.max(0, endNavPoint.startPageNumber - startNavPoint.startPageNumber - 1)
    for (let i = 1; i <= middleCount; i++) {
      const url = `${startNavPoint.startPageNumber + i}.pdf`
      const pageText = await (await this.fileParser.getTextDocument(url))?.getPlaintext(options)
      text += (options ? '\n' : '') + (pageText ?? '')
    }

    let endSpineOffset = 0
    if (startNavPoint.url !== endNavPoint.url) {
      const endPageText = await (await this.fileParser.getTextDocument(endNavPoint.url))?.getPlaintext(options)
      const endPageTextProcessed = removeCJCharWhitespace(endPageText)
      if (shouldContainEndPointText) {
        text += (options ? '\n' : '') + (endPageText ?? '')
        endSpineOffset = endPageText?.length ?? 0
      } else {
        const endPositionInProcessed = endPageTextProcessed?.indexOf(endNavPointTitle) ?? -1
        if (endPositionInProcessed >= 0 && endPageText) {
          const originEndPos = endPageText.indexOf(originEndNavPointTitle)
          if (originEndPos >= 0) {
            endSpineOffset = originEndPos
            text += (options ? '\n' : '') + endPageText.substring(0, originEndPos)
          } else {
            endSpineOffset = Math.min(endPositionInProcessed, endPageText.length)
            text += (options ? '\n' : '') + endPageText.substring(0, endSpineOffset)
          }
        } else {
          text += (options ? '\n' : '') + (endPageText ?? '')
          endSpineOffset = endPageText?.length ?? 0
        }
      }
    } else if (endPosition >= 0 && originStartPageText) {
      const originEndPos = originStartPageText.lastIndexOf(originEndNavPointTitle)
      endSpineOffset =
        originEndPos >= 0 ? originEndPos : Math.min(endPosition, originStartPageText.length)
    } else {
      endSpineOffset = originStartPageText?.length ?? 0
    }

    return {
      text,
      startNavPonit: startNavPoint,
      endNavPonit: endNavPoint,
      startFileIndex: startSpineIndex,
      startTextOffset: startSpineOffset,
      endFileIndex: endSpineIndex,
      endTextOffset: endSpineOffset,
    }
  }
}
