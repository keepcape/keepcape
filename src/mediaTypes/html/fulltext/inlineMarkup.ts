import { compareTagName } from '@foxycape/core/kernal/html/finder'
import {
  BLOCK_TAGS,
  EXCLUDED_TAGS,
  findWrappingAnchor,
  PRESERVED_INLINE_TAGS,
  type TextLine,
} from './innerText'

export { PRESERVED_INLINE_TAGS } from './innerText'

const ATTR_WHITELIST: Record<string, readonly string[]> = {
  a: ['href', 'title', 'target', 'rel'],
}

const PLACEHOLDER_RE = /<\/?x(\d+)>/g

export type InlineMark = {
  id: number
  tagName: string
  attrs: Record<string, string>
}

export type EncodedLineMarkup = {
  taggedText: string
  marks: InlineMark[]
}

const isSafeHref = (href: string): boolean => {
  const lower = href.trim().toLowerCase()
  return (
    !lower.startsWith('javascript:') &&
    !lower.startsWith('vbscript:') &&
    !lower.startsWith('data:')
  )
}

const copyWhitelistedAttrs = (el: Element): Record<string, string> => {
  const name = el.tagName.toLowerCase()
  const keys = ATTR_WHITELIST[name]
  if (!keys) {
    return {}
  }
  const attrs: Record<string, string> = {}
  for (const key of keys) {
    const value = el.getAttribute(key)
    if (value == null || value === '') {
      continue
    }
    if (key === 'href' && !isSafeHref(value)) {
      continue
    }
    attrs[key] = value
  }
  return attrs
}

const getPreservedAncestors = (text: Text): Element[] => {
  const chain: Element[] = []
  let crossedBlock = false
  let n: Element | null = text.parentElement
  while (n) {
    const name = n.tagName.toLowerCase()
    if (EXCLUDED_TAGS.has(name) || compareTagName(n.tagName, 'MT')) {
      break
    }
    const isBlock = BLOCK_TAGS.has(name)
    const isPreserved = PRESERVED_INLINE_TAGS.has(name)
    if (isPreserved && (!crossedBlock || name === 'a')) {
      chain.push(n)
    }
    if (isBlock) {
      crossedBlock = true
    }
    n = n.parentElement
  }
  return chain.reverse()
}

export const encodeLineMarkup = (line: TextLine): EncodedLineMarkup => {
  const marks: InlineMark[] = []
  const elementToId = new Map<Element, number>()
  const openStack: Element[] = []
  const parts: string[] = []

  const openMark = (el: Element) => {
    let id = elementToId.get(el)
    if (id === undefined) {
      id = marks.length
      elementToId.set(el, id)
      marks.push({
        id,
        tagName: el.tagName.toLowerCase(),
        attrs: copyWhitelistedAttrs(el),
      })
    }
    parts.push(`<x${id}>`)
    openStack.push(el)
  }

  const closeTop = () => {
    const el = openStack.pop()
    if (!el) {
      return
    }
    const id = elementToId.get(el)
    if (id !== undefined) {
      parts.push(`</x${id}>`)
    }
  }

  const closeUntil = (keep: Element[]) => {
    const keepSet = new Set(keep)
    while (openStack.length > 0 && !keepSet.has(openStack[openStack.length - 1])) {
      closeTop()
    }
  }

  for (const node of line.nodes) {
    if (node.nodeType !== Node.TEXT_NODE) {
      continue
    }
    const text = node as Text
    const ancestors = getPreservedAncestors(text)
    closeUntil(ancestors)
    for (let i = openStack.length; i < ancestors.length; i++) {
      openMark(ancestors[i])
    }
    parts.push(text.nodeValue ?? '')
  }
  while (openStack.length > 0) {
    closeTop()
  }

  return {
    taggedText: parts.join(''),
    marks,
  }
}

export const stripInlinePlaceholders = (text: string): string =>
  text.replace(/<\/?x\d+>/g, '')

type MarkupToken =
  | { kind: 'text'; value: string }
  | { kind: 'open'; id: number }
  | { kind: 'close'; id: number }

const tokenizeTaggedTranslation = (translated: string): MarkupToken[] => {
  const tokens: MarkupToken[] = []
  let lastIndex = 0
  PLACEHOLDER_RE.lastIndex = 0
  let match = PLACEHOLDER_RE.exec(translated)
  while (match) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'text', value: translated.slice(lastIndex, match.index) })
    }
    const id = Number(match[1])
    if (match[0].startsWith('</')) {
      tokens.push({ kind: 'close', id })
    } else {
      tokens.push({ kind: 'open', id })
    }
    lastIndex = match.index + match[0].length
    match = PLACEHOLDER_RE.exec(translated)
  }
  if (lastIndex < translated.length) {
    tokens.push({ kind: 'text', value: translated.slice(lastIndex) })
  }
  return tokens
}

const applyMarkAttrs = (el: Element, attrs: Record<string, string>) => {
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'href' && !isSafeHref(value)) {
      continue
    }
    el.setAttribute(key, value)
  }
}

const tryParseTaggedTranslation = (
  doc: Document,
  translated: string,
  marks: InlineMark[],
  omitAnchors = false,
): Node[] | null => {
  const markById = new Map(marks.map((mark) => [mark.id, mark]))
  const tokens = tokenizeTaggedTranslation(translated)
  const hasPlaceholder = tokens.some((token) => token.kind !== 'text')
  if (!hasPlaceholder) {
    return [doc.createTextNode(translated)]
  }

  const root: Node[] = []
  const stack: { id: number; el: Element | null }[] = []
  const opened = new Set<number>()

  const append = (node: Node) => {
    for (let i = stack.length - 1; i >= 0; i--) {
      const parent = stack[i].el
      if (parent) {
        parent.appendChild(node)
        return
      }
    }
    root.push(node)
  }

  for (const token of tokens) {
    if (token.kind === 'text') {
      if (token.value) {
        append(doc.createTextNode(token.value))
      }
      continue
    }
    if (token.kind === 'open') {
      const mark = markById.get(token.id)
      if (!mark || opened.has(token.id) || !PRESERVED_INLINE_TAGS.has(mark.tagName)) {
        return null
      }
      opened.add(token.id)
      if (omitAnchors && mark.tagName === 'a') {
        stack.push({ id: token.id, el: null })
        continue
      }
      const el = doc.createElement(mark.tagName)
      applyMarkAttrs(el, mark.attrs)
      append(el)
      stack.push({ id: token.id, el })
      continue
    }
    const top = stack[stack.length - 1]
    if (!top || top.id !== token.id) {
      return null
    }
    stack.pop()
  }

  return root
}

export const hydrateLineMarkup = (
  doc: Document,
  translated: string,
  marks: InlineMark[],
  options?: { omitAnchors?: boolean },
): Node[] => {
  if (marks.length === 0) {
    return [doc.createTextNode(stripInlinePlaceholders(translated))]
  }
  const parsed = tryParseTaggedTranslation(doc, translated, marks, options?.omitAnchors === true)
  if (!parsed) {
    return [doc.createTextNode(stripInlinePlaceholders(translated))]
  }
  return parsed
}

export const fillMtElement = (
  mt: Element,
  line: TextLine,
  translated: string,
  options?: { omitAnchors?: boolean },
): void => {
  const { marks } = encodeLineMarkup(line)
  const nodes = hydrateLineMarkup(mt.ownerDocument, translated, marks, {
    omitAnchors: options?.omitAnchors ?? !!findWrappingAnchor(mt),
  })
  mt.replaceChildren(...nodes)
}
