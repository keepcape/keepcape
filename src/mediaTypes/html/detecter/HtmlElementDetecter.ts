import {
  FileLocation,
  type IDocument,
  type IRenderer,
} from '@foxycape/core/kernal'
import {
  compareTagName,
  getElementByNameAndIndex,
  getElementIndex,
} from '@foxycape/core/kernal/html/finder'
import {
  checkIsAbsoluteUrl,
  combineUrlSegments,
  getUrlFragment,
} from '@foxycape/core/kernal/common/url'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import type { FootnoteDetectResult, LinkDetectResult } from './types'

const DEFAULT_FOOTNOTE_IDENTITIES = [
  'footnote',
  'noteref',
  'endnote',
  'note',
  'annotation',
  'rearnote',
]

const FB2_MOBI_EXTENSIONS = ['.fb2', '.mobi', '.azw3']

const isFb2OrMobi = (extension: string) => {
  const normalized = extension.toLowerCase().startsWith('.')
    ? extension.toLowerCase()
    : `.${extension.toLowerCase()}`
  return FB2_MOBI_EXTENSIONS.includes(normalized)
}

const getHtmlContentContainer = async (doc: IDocument | undefined | null) => {
  if (!doc) {
    return null
  }
  const loaded = doc.getContentContainer()
  if (loaded) {
    return loaded
  }
  const htmlDoc = doc as IHtmlDocument
  return (await htmlDoc.getVirtualContentContainer?.()) ?? null
}

/** True when the jump target or an ancestor is display:none. */
const isHiddenByDisplay = (element: Element) => {
  const view = element.ownerDocument?.defaultView
  let current: Element | null = element
  while (current) {
    const inlineDisplay = (current as HTMLElement).style?.display?.toLowerCase()
    if (inlineDisplay === 'none') {
      return true
    }
    if (view) {
      const display = view.getComputedStyle(current).display?.toLowerCase()
      if (display === 'none') {
        return true
      }
    }
    current = current.parentElement
  }
  return false
}

export class HtmlElementDetecter {
  constructor(public readonly renderer: IRenderer) {}

  checkElementIsAnchor = (element: Element) => compareTagName(element?.tagName, 'A')

  async detectFootnote(doc: IDocument, element: Element | null): Promise<FootnoteDetectResult | null> {
    if (!element) {
      return null
    }
    if (element.hasAttribute('data-wr-footernote')) {
      return {
        element,
        isFootnote: true,
        footnote: element.getAttribute('data-wr-footernote')?.trim() ?? '',
        footnoteIsVisible: false,
        targetHref: null,
      }
    }
    const resolved = await this.resolveLinkTarget(doc, element)
    if (resolved.type === 'footnote') {
      const href = element.getAttribute('href') ?? ''
      const finalHref = resolved.footnoteInfo.targetHref
        ? resolved.footnoteInfo.targetHref
        : href.startsWith('#')
          ? doc.url + href
          : doc.getRoot() + href
      return {
        element,
        isFootnote: true,
        footnote: resolved.footnoteInfo.footnote,
        footnoteIsVisible: resolved.footnoteInfo.footnoteIsVisible,
        targetHref: finalHref,
      }
    }
    return null
  }

  async detectLink(doc: IDocument, element: Element | null): Promise<LinkDetectResult> {
    if (!element) {
      return { isExternal: false }
    }
    const resolved = await this.resolveLinkTarget(doc, element)
    if (resolved.type === 'none') {
      return { isExternal: false }
    }
    if (resolved.type === 'external') {
      return { isExternal: true, url: resolved.url, location: new FileLocation(resolved.url) }
    }
    if (resolved.type === 'footnote') {
      return { isExternal: false }
    }
    return { isExternal: false, location: resolved.location }
  }

  private async resolveLinkTarget(doc: IDocument, element: Element) {
    const originHref = element.getAttribute('href')
    if (!originHref) {
      return { type: 'none' as const }
    }

    if (checkIsAbsoluteUrl(originHref, true)) {
      return { type: 'external' as const, url: originHref }
    }

    const enableShowQuickFootnote = true
    const anchorPosition = originHref.indexOf('#')
    const anchor = anchorPosition >= 0 ? originHref.substring(anchorPosition + 1) : ''
    const owner = this.renderer.owner

    if (anchorPosition == 0) {
      const target = element.ownerDocument.getElementById(anchor)
      if (target != null) {
        const { isFootnote, footnote, footnoteIsVisible } = await this.findFootnote(
          element,
          doc,
          anchor,
        )
        if (enableShowQuickFootnote && isFootnote) {
          return {
            type: 'footnote' as const,
            footnoteInfo: { isFootnote: true as const, footnote, footnoteIsVisible },
          }
        }
        const contentContainer = await getHtmlContentContainer(doc)
        const location = new FileLocation(doc.url)
        location.tagName = target.tagName
        location.tagIndex = contentContainer ? getElementIndex(contentContainer, target) : 0
        return { type: 'internal' as const, location }
      }
      if (isFb2OrMobi(owner.extension)) {
        const location = await owner.getFileParser().buildLocation(originHref)
        const { targetElement, forceHide, targetDoc } = await this.findTargetElementByLocation(
          element,
          location,
        )
        if (targetElement && targetDoc) {
          const { isFootnote, footnote, footnoteIsVisible } = await this.findFootnote(
            element,
            targetDoc,
            targetElement as HTMLElement,
          )
          if (enableShowQuickFootnote && isFootnote) {
            const originLocation = getUrlFragment(originHref)
            const targetLocation = getUrlFragment(location.url)
            let targetHref = ''
            if (
              originLocation &&
              targetLocation &&
              originLocation.urlWithoutAnchor != targetLocation.urlWithoutAnchor
            ) {
              targetHref =
                targetDoc.getRoot() +
                targetLocation.urlWithoutAnchor +
                (originLocation.anchor ? `#${originLocation.anchor}` : '')
            }
            return {
              type: 'footnote' as const,
              footnoteInfo: {
                isFootnote: true as const,
                footnote,
                footnoteIsVisible: forceHide ? !forceHide : footnoteIsVisible,
                targetHref,
              },
            }
          }
          location.storeCurrent = true
          location.from = 'internal-link'
          return { type: 'internal' as const, location }
        }
      }
      return { type: 'none' as const }
    } else {
      const fullUrl = combineUrlSegments(doc.getRoot(), originHref)
      if (anchorPosition > 0) {
        const targetDoc = owner.getRenderer().getDocument(fullUrl)
        if (targetDoc) {
          const { isFootnote, footnote, footnoteIsVisible } = await this.findFootnote(
            element,
            targetDoc,
            anchor,
          )
          if (enableShowQuickFootnote && isFootnote) {
            return {
              type: 'footnote' as const,
              footnoteInfo: { isFootnote: true as const, footnote, footnoteIsVisible },
            }
          }
        }
      }
      const location = await owner.getFileParser().buildLocation(fullUrl)
      const { targetElement, forceHide, targetDoc } = await this.findTargetElementByLocation(
        element,
        location,
      )
      if (targetElement && targetDoc) {
        const { isFootnote, footnote, footnoteIsVisible } = await this.findFootnote(
          element,
          targetDoc,
          targetElement as HTMLElement,
        )
        if (enableShowQuickFootnote && isFootnote) {
          return {
            type: 'footnote' as const,
            footnoteInfo: {
              isFootnote: true as const,
              footnote,
              footnoteIsVisible: forceHide ? !forceHide : footnoteIsVisible,
            },
          }
        }
      }
      location.storeCurrent = true
      location.from = 'internal-link'
      return { type: 'internal' as const, location }
    }
  }

  private findAllFootnotes = async (doc: IDocument) => {
    const contentContainer = await getHtmlContentContainer(doc)
    const footnoteMap = new Map<string, Element>()
    if (!contentContainer) {
      return footnoteMap
    }
    const query = DEFAULT_FOOTNOTE_IDENTITIES.map((x) => `[class*=${x}]`).join(',')
    const footnotes = contentContainer.querySelectorAll(query)
    for (const item of footnotes) {
      const matchResult = item.textContent?.trim().match(/^[\[【（(](\d+)[】）)\]]/)
      if (matchResult?.index == 0) {
        footnoteMap.set(matchResult[0], item)
      }
    }
    return footnoteMap
  }

  private checkStartElementIsRight = (startElement: Element) =>
    !!startElement.textContent?.trim().match(/^[\[【（(](\d+)[】）)\]]$/)

  private checkTargetElementIsRight = (startElement: Element, targetElement: Element) => {
    if (!this.checkStartElementIsRight(startElement)) {
      return false
    }
    const startElementKey = this.getStartElementKey(startElement)
    if (!startElementKey) {
      return false
    }
    return targetElement.textContent?.trim().startsWith(startElementKey) ?? false
  }

  private getStartElementKey = (startElement: Element) =>
    startElement.textContent?.trim().match(/^[\[【（(](\d+)[】）)\]]$/)?.[0]

  private findTargetElementByLocation = async (trigger: Element, location: FileLocation) => {
    let targetElement: Element | undefined
    let forceHide = false
    let targetDoc: IDocument | undefined
    if (!location?.url) {
      return { targetElement, forceHide, targetDoc }
    }
    targetDoc = this.renderer.owner.getRenderer().getDocument(location.url)
    if (!targetDoc) {
      return { targetElement, forceHide, targetDoc }
    }
    if (location.tagName && location.tagIndex >= 0) {
      const contentContainer = await getHtmlContentContainer(targetDoc)
      if (contentContainer) {
        targetElement = getElementByNameAndIndex(
          contentContainer,
          location.tagName,
          location.tagIndex,
        )
      }
      if (!targetElement) {
        const footnoteMap = await this.findAllFootnotes(targetDoc)
        targetElement = this.findTargetElement(trigger, footnoteMap)
      } else {
        const targetElementIsRight = this.checkTargetElementIsRight(trigger, targetElement)
        if (!targetElementIsRight) {
          const footnoteMap = await this.findAllFootnotes(targetDoc)
          if (footnoteMap.size > 0) {
            targetElement = this.findTargetElement(trigger, footnoteMap)
            forceHide = true
          }
        }
      }
    } else {
      const footnoteMap = await this.findAllFootnotes(targetDoc)
      targetElement = this.findTargetElement(trigger, footnoteMap)
      forceHide = true
    }
    return { targetElement, forceHide, targetDoc }
  }

  private findTargetElement = (trigger: Element, footnoteMap: Map<string, Element>) => {
    if (!this.checkStartElementIsRight(trigger)) {
      return undefined
    }
    const startElementKey = this.getStartElementKey(trigger)
    if (!startElementKey) {
      return undefined
    }
    for (const [key, value] of footnoteMap) {
      if (startElementKey != key) {
        continue
      }
      if (trigger == value) {
        return undefined
      }
      const descendants = value.querySelectorAll('*')
      for (const descendant of descendants) {
        if (descendant == trigger) {
          return undefined
        }
      }
      return value
    }
    return undefined
  }

  private checkElementIsSupOrSub = (element: Element) => {
    const sourceElementWindow = element.ownerDocument.defaultView
    const isSup =
      compareTagName(element.tagName, 'SUP') ||
      (compareTagName(element.tagName, 'A') &&
        compareTagName(element.parentElement?.tagName, 'SUP')) ||
      (compareTagName(element.tagName, 'A') &&
        sourceElementWindow &&
        sourceElementWindow.getComputedStyle(element.parentElement).verticalAlign?.toLowerCase() ==
          'super')
    if (isSup) {
      return isSup
    }
    return (
      compareTagName(element.tagName, 'SUB') ||
      (compareTagName(element.tagName, 'A') &&
        compareTagName(element.parentElement?.tagName, 'SUB')) ||
      (compareTagName(element.tagName, 'A') &&
        sourceElementWindow &&
        sourceElementWindow.getComputedStyle(element.parentElement).verticalAlign?.toLowerCase() ==
          'sub')
    )
  }

  private checkContainFootnoteIdentity = (footnoteIdentity: string | undefined) =>
    !!footnoteIdentity && DEFAULT_FOOTNOTE_IDENTITIES.some((item) => footnoteIdentity.includes(item))

  private findFootnote = async (
    trigger: Element,
    targetDoc: IDocument | undefined,
    target: string | HTMLElement,
  ) => {
    const empty = { isFootnote: false, footnote: '', footnoteIsVisible: true }
    if (!targetDoc) {
      return empty
    }
    const contentContainer = await getHtmlContentContainer(targetDoc)
    if (!contentContainer) {
      return empty
    }
    const targetElement =
      typeof target === 'string' ? contentContainer.ownerDocument.getElementById(target) : target
    let isFootnote = false
    let footnote = ''
    let footnoteIsVisible = true
    if (!targetElement) {
      return { isFootnote, footnote, footnoteIsVisible }
    }
    let footnoteIdentity = (
      targetElement.getAttribute('epub:type') ?? targetElement.getAttribute('class')
    )?.toLowerCase()
    let footnoteElement: Element | null = targetElement
    if (!this.checkContainFootnoteIdentity(footnoteIdentity)) {
      footnoteIdentity = (
        targetElement.parentElement?.getAttribute('epub:type') ??
        targetElement.parentElement?.getAttribute('class')
      )?.toLowerCase()
      footnoteElement = targetElement.parentElement
    }
    if (!this.checkContainFootnoteIdentity(footnoteIdentity)) {
      const isSupOrSub = this.checkElementIsSupOrSub(trigger)
      if (isSupOrSub) {
        footnoteIdentity = targetElement.id ?? ''
        if (this.checkContainFootnoteIdentity(footnoteIdentity)) {
          footnoteElement =
            trigger.textContent?.trim() == targetElement.textContent?.trim()
              ? targetElement.parentElement
              : targetElement
        }
      }
    }
    if (this.checkContainFootnoteIdentity(footnoteIdentity) && footnoteElement) {
      const isSupOrSub = this.checkElementIsSupOrSub(targetElement)
      if (!isSupOrSub) {
        isFootnote = true
        if (compareTagName(footnoteElement.tagName, 'BODY')) {
          footnote = targetElement.textContent ?? ''
        } else {
          footnote = footnoteElement.textContent ?? ''
          if (footnote.trim().length < 5) {
            const parentElementText = footnoteElement.parentElement?.textContent?.trim()
            if (parentElementText && parentElementText.length < 500 && parentElementText.startsWith(footnote)) {
              footnote = parentElementText
            }
          }
        }
        if (isHiddenByDisplay(targetElement)) {
          footnoteIsVisible = false
        }
      }
    }
    return { isFootnote, footnote, footnoteIsVisible }
  }
}
