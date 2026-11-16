import type { AnnotationIconName } from './markTypeIcon'
import { buildAnnotationIconMarkdown } from './markTypeIcon'

export type AnnotationExportKind = 'highlight' | 'translate' | 'explain' | 'lookup'

export type AnnotationExportIcon = {
  name: AnnotationIconName
  color: string
}

export type AnnotationExportSection = {
  title: string
  body: string
}

export type AnnotationExportItem = {
  id: string
  kind: AnnotationExportKind
  text: string
  navUrl?: string
  navTitle?: string
  pageNumber?: number
  progress?: number
  updatedAt?: number
  icon?: AnnotationExportIcon
  imageDataUrl?: string
  notes?: string[]
  sections?: AnnotationExportSection[]
}

export type AnnotationMarkdownOptions = {
  includeIcon: boolean
  includeTime: boolean
  includeLocation: boolean
}

export type AnnotationMarkdownCopy = {
  other: string
  page: (page: number) => string
}

export type AnnotationLayoutBlock =
  | { type: 'heading'; level: number; title: string }
  | { type: 'item'; item: AnnotationExportItem }

export type MarkdownNavNode = {
  title?: string
  url?: string | null
  children?: readonly MarkdownNavNode[]
}

const MARKDOWN_BREAK = '  \n'

const DEFAULT_COPY: AnnotationMarkdownCopy = {
  other: 'Other',
  page: (page) => `Page ${page}`,
}

const FILE_KIND: Record<AnnotationExportKind, string> = {
  highlight: 'highlights',
  translate: 'translates',
  explain: 'explains',
  lookup: 'lookups',
}

const pad = (value: number) => String(value).padStart(2, '0')

/** Local calendar time, never a relative phrase such as "today" or "1 hour ago". */
export const formatAbsoluteLocalDateTime = (stamp: number) => {
  const date = new Date(stamp)
  if (Number.isNaN(date.getTime())) {
    return ''
  }
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`
}

export const formatAnnotationFileDate = (date = new Date()) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export const buildAnnotationFileName = (
  title: string,
  kind: AnnotationExportKind,
  date = new Date(),
) => {
  const trimmed = title.trim().replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/\s+/g, ' ')
  const safeTitle = (trimmed || 'marks').slice(0, 40).trim() || 'marks'
  return `${safeTitle}-${FILE_KIND[kind]}-${formatAnnotationFileDate(date)}.md`
}

export const formatAnnotationLocation = (
  item: Pick<AnnotationExportItem, 'pageNumber' | 'progress'>,
  pageLabel: (page: number) => string,
) => {
  const parts: string[] = []
  if (typeof item.pageNumber === 'number' && Number.isFinite(item.pageNumber)) {
    parts.push(pageLabel(item.pageNumber))
  }
  if (typeof item.progress === 'number' && Number.isFinite(item.progress)) {
    parts.push(`${(item.progress * 100).toFixed(2)}%`)
  }
  return parts.join(' · ')
}

const readingOrder = (left: AnnotationExportItem, right: AnnotationExportItem) => {
  const leftProgress = typeof left.progress === 'number' && Number.isFinite(left.progress)
    ? left.progress
    : Number.POSITIVE_INFINITY
  const rightProgress = typeof right.progress === 'number' && Number.isFinite(right.progress)
    ? right.progress
    : Number.POSITIVE_INFINITY
  if (leftProgress !== rightProgress) {
    return leftProgress - rightProgress
  }
  const leftPage = typeof left.pageNumber === 'number' ? left.pageNumber : Number.POSITIVE_INFINITY
  const rightPage = typeof right.pageNumber === 'number' ? right.pageNumber : Number.POSITIVE_INFINITY
  if (leftPage !== rightPage) {
    return leftPage - rightPage
  }
  return (left.updatedAt ?? 0) - (right.updatedAt ?? 0)
}

const renderItem = (
  item: AnnotationExportItem,
  options: AnnotationMarkdownOptions,
  copy: AnnotationMarkdownCopy,
) => {
  const lines: string[] = []
  if (item.imageDataUrl?.trim()) {
    lines.push(`![](${item.imageDataUrl.trim()})`)
  }
  const icon = options.includeIcon && item.icon
    ? `${buildAnnotationIconMarkdown(item.icon.name, item.icon.color)} `
    : ''
  const text = item.text ?? ''
  if (icon || text) {
    lines.push(`${icon}${text}`)
  }
  for (const note of item.notes ?? []) {
    const content = note.trim()
    if (content) {
      lines.push(content)
    }
  }
  for (const section of item.sections ?? []) {
    const title = section.title.trim()
    const body = section.body.trim()
    if (!title && !body) {
      continue
    }
    if (title) {
      lines.push(`**${title}**`)
    }
    if (body) {
      lines.push(body)
    }
  }
  if (options.includeLocation) {
    const location = formatAnnotationLocation(item, copy.page)
    if (location) {
      lines.push(location)
    }
  }
  if (options.includeTime && typeof item.updatedAt === 'number') {
    const time = formatAbsoluteLocalDateTime(item.updatedAt)
    if (time) {
      lines.push(time)
    }
  }
  if (lines.length === 0) {
    return ''
  }
  return `${lines.join(MARKDOWN_BREAK)}${MARKDOWN_BREAK}\n`
}

const topNavPoints = (points: readonly MarkdownNavNode[]) => {
  if (points.length === 1 && (points[0]?.children?.length ?? 0) > 0) {
    return points[0]!.children ?? []
  }
  return points
}

const takeLooseByTitle = (loose: AnnotationExportItem[], title: string) => {
  const name = title.trim()
  if (!name) {
    return []
  }
  const matched: AnnotationExportItem[] = []
  for (let index = loose.length - 1; index >= 0; index -= 1) {
    if ((loose[index]?.navTitle ?? '').trim() === name) {
      const [item] = loose.splice(index, 1)
      if (item) {
        matched.push(item)
      }
    }
  }
  return matched.sort(readingOrder)
}

const layoutNode = (
  node: MarkdownNavNode,
  depth: number,
  bucket: Map<string, AnnotationExportItem[]>,
  loose: AnnotationExportItem[],
): AnnotationLayoutBlock[] => {
  const urlKey = node.url?.trim() ?? ''
  const direct = [
    ...(urlKey ? bucket.get(urlKey) ?? [] : []),
    ...takeLooseByTitle(loose, node.title ?? ''),
  ].sort(readingOrder)
  if (urlKey) {
    bucket.delete(urlKey)
  }
  const children: AnnotationLayoutBlock[] = []
  for (const child of node.children ?? []) {
    children.push(...layoutNode(child, depth + 1, bucket, loose))
  }
  if (direct.length === 0 && children.length === 0) {
    return []
  }
  const heading: AnnotationLayoutBlock = {
    type: 'heading',
    level: Math.min(2 + depth, 6),
    title: (node.title ?? '').trim() || 'No Title',
  }
  return [
    heading,
    ...direct.map((item): AnnotationLayoutBlock => ({ type: 'item', item })),
    ...children,
  ]
}

export const layoutAnnotationBlocks = (
  items: AnnotationExportItem[],
  navPoints: readonly MarkdownNavNode[],
  copy: AnnotationMarkdownCopy = DEFAULT_COPY,
) => {
  const bucket = new Map<string, AnnotationExportItem[]>()
  const loose: AnnotationExportItem[] = []
  for (const item of items) {
    const url = item.navUrl?.trim() ?? ''
    if (!url) {
      loose.push(item)
      continue
    }
    const list = bucket.get(url)
    if (list) {
      list.push(item)
    } else {
      bucket.set(url, [item])
    }
  }
  const blocks: AnnotationLayoutBlock[] = []
  for (const root of topNavPoints(navPoints)) {
    blocks.push(...layoutNode(root, 0, bucket, loose))
  }
  const remaining = [...loose]
  for (const list of bucket.values()) {
    remaining.push(...list)
  }
  if (remaining.length > 0) {
    blocks.push({ type: 'heading', level: 2, title: copy.other })
    for (const item of remaining.sort(readingOrder)) {
      blocks.push({ type: 'item', item })
    }
  }
  return blocks
}

export const buildAnnotationMarkdown = (
  items: AnnotationExportItem[],
  navPoints: readonly MarkdownNavNode[],
  options: AnnotationMarkdownOptions,
  copy: AnnotationMarkdownCopy = DEFAULT_COPY,
) => {
  let result = ''
  for (const block of layoutAnnotationBlocks(items, navPoints, copy)) {
    if (block.type === 'heading') {
      result += `${'#'.repeat(block.level)} ${block.title}\n\n`
      continue
    }
    result += renderItem(block.item, options, copy)
  }
  return result
}

const renderPlainItem = (
  item: AnnotationExportItem,
  options: AnnotationMarkdownOptions,
  copy: AnnotationMarkdownCopy,
) => {
  const lines: string[] = []
  const text = item.text?.trim() ?? ''
  if (text) {
    lines.push(text)
  }
  for (const note of item.notes ?? []) {
    const content = note.trim()
    if (content) {
      lines.push(content)
    }
  }
  for (const section of item.sections ?? []) {
    const title = section.title.trim()
    const body = section.body.trim()
    if (title) {
      lines.push(title)
    }
    if (body) {
      lines.push(body)
    }
  }
  if (options.includeLocation) {
    const location = formatAnnotationLocation(item, copy.page)
    if (location) {
      lines.push(location)
    }
  }
  if (options.includeTime && typeof item.updatedAt === 'number') {
    const time = formatAbsoluteLocalDateTime(item.updatedAt)
    if (time) {
      lines.push(time)
    }
  }
  return lines.join('\n')
}

export const buildAnnotationPlainText = (
  items: AnnotationExportItem[],
  navPoints: readonly MarkdownNavNode[],
  options: AnnotationMarkdownOptions,
  copy: AnnotationMarkdownCopy = DEFAULT_COPY,
) => {
  const parts: string[] = []
  for (const block of layoutAnnotationBlocks(items, navPoints, copy)) {
    if (block.type === 'heading') {
      const title = block.title.trim()
      if (title) {
        parts.push(title)
      }
      continue
    }
    const body = renderPlainItem(block.item, options, copy)
    if (body) {
      parts.push(body)
    }
  }
  return parts.join('\n\n')
}
