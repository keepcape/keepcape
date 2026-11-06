import { getDocumentBody } from '@foxycape/core/kernal/html/finder'
import type { ITextDocument } from '@foxycape/core/kernal/ITextDocument'
import type { IHtmlTextDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlTextDocument'

const BLOCK_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'details',
  'dialog',
  'dd',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hgroup',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
])

const isBlockElement = (el: Element) => BLOCK_TAGS.has(el.tagName?.toLowerCase() ?? '')

const isBrElement = (el: Element) => (el.tagName?.toLowerCase() ?? '') === 'br'

const nearestBlockContainer = (node: Node, fence: Element): Element => {
  let current: Node | null = node
  while (current) {
    if (current === fence) {
      return fence
    }
    if (current.nodeType === Node.ELEMENT_NODE) {
      const el = current as Element
      if (isBlockElement(el)) {
        return el
      }
    }
    current = current.parentNode
  }
  return fence
}

const normalizeBreakOffsets = (breaks: number[], textLength: number) => {
  const unique = new Set<number>()
  for (const value of breaks) {
    const offset = Math.floor(value)
    if (offset > 0 && offset < textLength) {
      unique.add(offset)
    }
  }
  return [...unique].sort((left, right) => left - right)
}

export const inferWeakSpineBreaks = (text: string): number[] => {
  const breaks: number[] = []
  const pattern = /\n{2,}/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(text))) {
    breaks.push(match.index + match[0].length)
  }
  return normalizeBreakOffsets(breaks, text.length)
}

export const collectHtmlSpineBreaks = (root: ParentNode): number[] => {
  const fence =
    root.nodeType === Node.DOCUMENT_NODE ? getDocumentBody(root as Document) : (root as Element)
  if (!fence) {
    return []
  }
  const breaks: number[] = []
  let offset = 0
  let previousText: Text | null = null

  const visit = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const textNode = node as Text
      if (
        previousText &&
        nearestBlockContainer(previousText, fence) !== nearestBlockContainer(textNode, fence)
      ) {
        breaks.push(offset)
      }
      offset += (textNode.nodeValue ?? '').length
      previousText = textNode
      return
    }
    if (node.nodeType !== Node.ELEMENT_NODE) {
      return
    }
    const el = node as Element
    if (isBrElement(el)) {
      breaks.push(offset)
      previousText = null
      return
    }
    const children = el.childNodes
    for (let i = 0; i < children.length; i++) {
      visit(children[i])
    }
  }

  visit(fence)
  return normalizeBreakOffsets(breaks, offset)
}

export const collectSpineBreaksFromTextDocument = async (
  textDocument: ITextDocument,
): Promise<number[] | undefined> => {
  const htmlDocument = textDocument as Partial<IHtmlTextDocument>
  if (typeof htmlDocument.getFormattedDocument !== 'function') {
    return undefined
  }
  try {
    const document = await htmlDocument.getFormattedDocument()
    const body = getDocumentBody(document)
    if (!body) {
      return undefined
    }
    return collectHtmlSpineBreaks(body)
  } catch {
    return undefined
  }
}

export const resolveFlowSpineBreaks = (text: string, breaks?: number[]) =>
  breaks ? normalizeBreakOffsets(breaks, text.length) : inferWeakSpineBreaks(text)
