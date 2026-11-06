import { sanitizeFileName } from '@/fileVisitor'

export type OpdsEntry = {
  id: string
  title: string
  author: string
  summary: string
  publisher: string
  issueDate: string
  coverUrl: string
  isFolder: boolean
  /** Feed to open when this row is a catalog. */
  feedUrl?: string
  /** File to import when this row is a book. Missing means the row is visible but not importable. */
  downloadUrl?: string
  extension?: string
}

export type OpdsFeedSearch = {
  /** URL template containing {searchTerms}. */
  template?: string
  /** OpenSearch description document that yields a template. */
  descriptorUrl?: string
}

export type OpdsFeedPage = {
  entries: OpdsEntry[]
  nextUrl?: string
  search?: OpdsFeedSearch
}

export type OpdsCrumb = {
  id: string
  name: string
}

export type OpdsCrumbView =
  | { kind: 'crumb'; index: number; name: string; current: boolean }
  | { kind: 'ellipsis'; indexes: number[] }

export type OpdsFolderCache = {
  pages: OpdsEntry[][]
  /** URL that loads the following page. Missing means this page is the last. */
  nextLinks: Array<string | undefined>
  search?: OpdsFeedSearch
}

type OpdsLink = {
  rels: string[]
  href: string
  /** Original href when it contains an OpenSearch placeholder such as {searchTerms}. */
  templateHref: string
  type: string
  title: string
}

const FILE_NAME_LIMIT = 120

const ACQUISITION_RELS = new Set([
  'http://opds-spec.org/acquisition',
  'http://opds-spec.org/acquisition/open-access',
])

/** Catalogs such as CBETA publish the OPDS IRI with https; the spec uses http. */
const canonicalOpdsRel = (rel: string) => rel.replace(/^https:\/\/opds-spec\.org\//i, 'http://opds-spec.org/')

const hasOpdsRel = (link: OpdsLink, rel: string) => link.rels.some((item) => canonicalOpdsRel(item) === rel)

const EXTENSION_RANK: Record<string, number> = {
  '.epub': 1,
  '.pdf': 2,
  '.azw3': 3,
  '.mobi': 4,
}

const mimeOf = (type: string) => type.split(';')[0]?.trim().toLowerCase() ?? ''

const isCatalogMime = (type: string) => {
  const mime = mimeOf(type)
  return mime === 'application/atom+xml' || mime === 'application/opds+json'
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

export const opdsPlainText = (value: string) =>
  value
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim()

const resolveUrl = (baseUrl: string, href: string) => {
  const raw = href.trim()
  if (!raw || raw.includes('{')) {
    return ''
  }
  try {
    return new URL(raw, baseUrl).href
  } catch {
    return ''
  }
}

/** Keep {searchTerms} intact while resolving a relative OpenSearch template. */
const resolveSearchTemplate = (baseUrl: string, href: string) => {
  const raw = href.trim()
  if (!raw) {
    return ''
  }
  const tokens: string[] = []
  const masked = raw.replace(/\{[^}]+\}/g, (token) => {
    const mark = `__OPDS_TOKEN_${tokens.length}__`
    tokens.push(token)
    return mark
  })
  try {
    const resolved = new URL(masked, baseUrl).href
    return tokens.reduce((url, token, index) => url.replace(`__OPDS_TOKEN_${index}__`, token), resolved)
  } catch {
    return ''
  }
}

const linkFrom = (
  baseUrl: string,
  rel: unknown,
  href: unknown,
  type: unknown,
  title: unknown,
): OpdsLink => {
  const raw = typeof href === 'string' ? href.trim() : ''
  const templated = raw.includes('{')
  return {
    rels: relsOf(rel),
    href: templated ? '' : resolveUrl(baseUrl, raw),
    templateHref: templated ? resolveSearchTemplate(baseUrl, raw) : '',
    type: typeof type === 'string' ? type : '',
    title: typeof title === 'string' ? title.trim() : '',
  }
}

const relsOf = (value: unknown) => {
  if (Array.isArray(value)) {
    return value.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
  }
  if (typeof value !== 'string') {
    return []
  }
  return value.split(/\s+/).filter(Boolean)
}

const extensionFromType = (type: string) => {
  const mime = mimeOf(type)
  if (mime === 'application/epub+zip') {
    return '.epub'
  }
  if (mime === 'application/pdf') {
    return '.pdf'
  }
  if (mime === 'application/vnd.amazon.mobi8-ebook' || mime === 'application/x-mobi8-ebook') {
    return '.azw3'
  }
  if (mime === 'application/x-mobipocket-ebook' || mime === 'application/vnd.amazon.ebook') {
    return '.mobi'
  }
  return ''
}

const extensionFromUrl = (url: string) => {
  try {
    const path = new URL(url).pathname.toLowerCase()
    const known = ['.epub', '.pdf', '.azw3', '.mobi'] as const
    return known.find((extension) => path.endsWith(extension)) ?? ''
  } catch {
    return ''
  }
}

const extensionOf = (link: OpdsLink) => extensionFromType(link.type) || extensionFromUrl(link.href)

const isOpenAcquisition = (link: OpdsLink) =>
  link.rels.some((rel) => ACQUISITION_RELS.has(canonicalOpdsRel(rel)))

const prefersImages = (href: string) => /(?:^|[./_-])images(?:[./_-]|$)/i.test(href)

const downloadRank = (href: string, extension: string) => {
  const baseRank = EXTENSION_RANK[extension]
  if (baseRank == null) {
    return Number.POSITIVE_INFINITY
  }
  return extension === '.epub' && prefersImages(href) ? baseRank - 0.5 : baseRank
}

const bestDownload = (links: OpdsLink[]) => {
  let best: { href: string; extension: string; rank: number } | undefined
  for (const link of links) {
    if (!link.href || !isOpenAcquisition(link)) {
      continue
    }
    const extension = extensionOf(link)
    if (!extension || EXTENSION_RANK[extension] == null) {
      continue
    }
    const rank = downloadRank(link.href, extension)
    if (!best || rank < best.rank) {
      best = { href: link.href, extension, rank }
    }
  }
  return best
}

const COVER_REL = 'http://opds-spec.org/image'
const THUMBNAIL_REL = 'http://opds-spec.org/image/thumbnail'
const MIN_COVER_EDGE = 64
const OPENSEARCH_TYPE = 'application/opensearchdescription+xml'

const PAGING_RELS = new Set(['next', 'previous', 'prev', 'first', 'last'])

const blocksLooseCatalog = (rel: string) => {
  const value = rel.toLowerCase()
  return (
    value === 'self' ||
    value.endsWith('/self') ||
    value === 'related' ||
    value.endsWith('/related') ||
    value === 'search' ||
    value.endsWith('/search') ||
    PAGING_RELS.has(value) ||
    value.endsWith('/next') ||
    value.endsWith('/previous') ||
    value.endsWith('/prev') ||
    value.endsWith('/first') ||
    value.endsWith('/last')
  )
}

/**
 * Prefer rel="subsection". A catalog link with no rel, or only alternate, is still a folder.
 * self, related, search, and paging links stay off the list.
 */
const bestCatalogLink = (links: OpdsLink[]) =>
  links.find((link) => link.href && link.rels.includes('subsection')) ??
  links.find(
    (link) =>
      Boolean(link.href) &&
      isCatalogMime(link.type) &&
      !isOpenAcquisition(link) &&
      !link.rels.some(blocksLooseCatalog),
  )

const readUint32 = (bytes: Uint8Array, offset: number) =>
  ((bytes[offset] ?? 0) << 24) |
  ((bytes[offset + 1] ?? 0) << 16) |
  ((bytes[offset + 2] ?? 0) << 8) |
  (bytes[offset + 3] ?? 0)

const imageEdge = (bytes: Uint8Array) => {
  if (bytes.length >= 24 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return { width: readUint32(bytes, 16), height: readUint32(bytes, 20) }
  }
  if (bytes.length >= 10 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) {
    return { width: (bytes[6] ?? 0) | ((bytes[7] ?? 0) << 8), height: (bytes[8] ?? 0) | ((bytes[9] ?? 0) << 8) }
  }
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return undefined
  }
  let offset = 2
  while (offset + 8 < bytes.length) {
    if (bytes[offset] !== 0xff) {
      return undefined
    }
    const marker = bytes[offset + 1] ?? 0
    const size = ((bytes[offset + 2] ?? 0) << 8) | (bytes[offset + 3] ?? 0)
    if (marker >= 0xc0 && marker <= 0xc3) {
      return {
        height: ((bytes[offset + 5] ?? 0) << 8) | (bytes[offset + 6] ?? 0),
        width: ((bytes[offset + 7] ?? 0) << 8) | (bytes[offset + 8] ?? 0),
      }
    }
    if (size < 2) {
      return undefined
    }
    offset += 2 + size
  }
  return undefined
}

const decodeDataImage = (href: string) => {
  const comma = href.indexOf(',')
  if (comma < 0 || !href.startsWith('data:image/')) {
    return undefined
  }
  const meta = href.slice(0, comma)
  if (!/;base64/i.test(meta)) {
    return undefined
  }
  try {
    const binary = atob(href.slice(comma + 1).replace(/\s/g, ''))
    const bytes = new Uint8Array(binary.length)
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index)
    }
    return bytes
  } catch {
    return undefined
  }
}

/** Folder glyphs embedded as tiny data URIs are not book covers. */
const usableCover = (href: string) => {
  if (!href) {
    return ''
  }
  if (!href.startsWith('data:')) {
    return href
  }
  const bytes = decodeDataImage(href)
  const edge = bytes ? imageEdge(bytes) : undefined
  if (!edge || edge.width < MIN_COVER_EDGE || edge.height < MIN_COVER_EDGE) {
    return ''
  }
  return href
}

const coverFromLinks = (links: OpdsLink[]) =>
  usableCover(
    links.find((link) => link.href && hasOpdsRel(link, COVER_REL))?.href ||
      links.find((link) => link.href && link.rels.includes('cover'))?.href ||
      links.find((link) => link.href && hasOpdsRel(link, THUMBNAIL_REL))?.href ||
      '',
  )

const coverFromImages = (links: OpdsLink[]) =>
  coverFromLinks(links) || usableCover(links.find((link) => link.href)?.href || '')

const isOpdsSearchType = (type: string) => {
  const mime = mimeOf(type)
  return mime === 'application/atom+xml' || mime === 'application/opds+json' || type.toLowerCase().includes('opds')
}

const isSearchRel = (rel: string) => rel === 'search' || rel.endsWith('/search')

const searchOf = (links: OpdsLink[]): OpdsFeedSearch | undefined => {
  const searchLinks = links.filter((link) => link.rels.some(isSearchRel))
  const inline = searchLinks.find(
    (link) => link.templateHref.includes('{searchTerms}') && (isOpdsSearchType(link.type) || !link.type),
  )
  if (inline) {
    return { template: inline.templateHref }
  }
  const descriptor = searchLinks.find((link) => mimeOf(link.type) === OPENSEARCH_TYPE && link.href)
  if (descriptor) {
    return { descriptorUrl: descriptor.href }
  }
  const anyTemplate = searchLinks.find((link) => link.templateHref.includes('{searchTerms}'))
  if (anyTemplate) {
    return { template: anyTemplate.templateHref }
  }
  return undefined
}

const SUMMARY_FIELD_RE =
  /Summary:\s*(.+?)(?:\s+(?:Reading Level|Author|EBook No\.|Published|Downloads|Language|Subject|LoCC|Category|Rights):|$)/

const readableSummary = (value: string) => {
  const summary = value.match(SUMMARY_FIELD_RE)?.[1]?.trim()
  return summary || value
}

const namedText = (value: unknown) => {
  if (typeof value === 'string') {
    return opdsPlainText(value)
  }
  if (isRecord(value) && typeof value.name === 'string') {
    return opdsPlainText(value.name)
  }
  return ''
}

const editionPublished = (links: unknown) => {
  if (!Array.isArray(links)) {
    return ''
  }
  for (const link of links) {
    if (!isRecord(link) || !isRecord(link.properties) || !isRecord(link.properties.edition)) {
      continue
    }
    if (typeof link.properties.edition.published === 'string') {
      return link.properties.edition.published.trim()
    }
  }
  return ''
}

const readJsonLinks = (value: unknown, baseUrl: string): OpdsLink[] => {
  if (!Array.isArray(value)) {
    return []
  }
  const links: OpdsLink[] = []
  for (const item of value) {
    if (!isRecord(item)) {
      continue
    }
    links.push(linkFrom(baseUrl, item.rel, item.href, item.type, item.title))
    links.push(...readJsonLinks(item.children, baseUrl))
  }
  return links
}

const readAtomLinks = (element: Element, baseUrl: string): OpdsLink[] => {
  const links: OpdsLink[] = []
  for (const child of element.children) {
    if (child.localName !== 'link') {
      continue
    }
    links.push(
      linkFrom(baseUrl, child.getAttribute('rel'), child.getAttribute('href'), child.getAttribute('type'), child.getAttribute('title')),
    )
    links.push(...readAtomLinks(child, baseUrl))
  }
  return links
}

const childText = (element: Element, name: string) => {
  const child = [...element.children].find((item) => item.localName === name)
  return opdsPlainText(child?.textContent ?? '')
}

const atomAuthors = (element: Element) => {
  const names = [...element.children].flatMap((child) => {
    if (child.localName === 'creator') {
      return [opdsPlainText(child.textContent ?? '')]
    }
    if (child.localName !== 'author') {
      return []
    }
    const name = [...child.children].find((item) => item.localName === 'name')
    return [opdsPlainText(name?.textContent ?? child.textContent ?? '')]
  })
  return names.filter(Boolean).join(', ')
}

const jsonAuthors = (metadata: Record<string, unknown>) => {
  const author = metadata.author ?? metadata.authors
  const list = Array.isArray(author) ? author : author ? [author] : []
  return list
    .map((item) => {
      if (typeof item === 'string') {
        return item.trim()
      }
      if (isRecord(item) && typeof item.name === 'string') {
        return item.name.trim()
      }
      return ''
    })
    .filter(Boolean)
    .join(', ')
}

const emptyFacts = {
  publisher: '',
  issueDate: '',
  coverUrl: '',
}

const folderEntry = (title: string, author: string, summary: string, feedUrl: string): OpdsEntry => ({
  id: feedUrl,
  title: title || 'Untitled',
  author,
  summary,
  ...emptyFacts,
  isFolder: true,
  feedUrl,
})

const bookEntry = (
  title: string,
  author: string,
  summary: string,
  download: { href: string; extension: string } | undefined,
  id: string,
): OpdsEntry => ({
  id: download?.href || id || title || 'book',
  title: title || 'Untitled',
  author,
  summary,
  ...emptyFacts,
  isFolder: false,
  downloadUrl: download?.href,
  extension: download?.extension,
})

const entryFromLinks = (title: string, author: string, summary: string, links: OpdsLink[]) => {
  const download = bestDownload(links)
  if (download) {
    return bookEntry(title, author, summary, download, download.href)
  }
  const catalog = bestCatalogLink(links)
  if (!catalog?.href) {
    return undefined
  }
  return folderEntry(catalog.title || title, author, summary, catalog.href)
}

const applyFacts = (
  entry: OpdsEntry,
  facts: { publisher?: string; issueDate?: string; coverUrl?: string },
): OpdsEntry => ({
  ...entry,
  publisher: facts.publisher || '',
  issueDate: facts.issueDate || '',
  coverUrl: facts.coverUrl || '',
})

const editionKey = (entry: OpdsEntry) =>
  `${entry.title.trim().toLowerCase()}\n${entry.author.trim().toLowerCase()}`

/** Gutenberg lists the same book twice: one entry without images, one with. Keep the better file. */
const mergeBookEditions = (entries: OpdsEntry[]) => {
  const merged: OpdsEntry[] = []
  const indexByKey = new Map<string, number>()
  for (const entry of entries) {
    if (entry.isFolder || !entry.downloadUrl || !entry.extension) {
      merged.push(entry)
      continue
    }
    const key = editionKey(entry)
    const existingIndex = indexByKey.get(key)
    if (existingIndex == null) {
      indexByKey.set(key, merged.length)
      merged.push(entry)
      continue
    }
    const current = merged[existingIndex]
    if (!current?.downloadUrl || !current.extension) {
      continue
    }
    if (downloadRank(entry.downloadUrl, entry.extension) < downloadRank(current.downloadUrl, current.extension)) {
      merged[existingIndex] = entry
    }
  }
  return merged
}

const sortEntries = (entries: OpdsEntry[]) => {
  const seen = new Set<string>()
  const unique = mergeBookEditions(entries).filter((entry) => {
    if (!entry.id || seen.has(entry.id)) {
      return false
    }
    seen.add(entry.id)
    return true
  })
  unique.sort((left, right) => {
    if (left.isFolder !== right.isFolder) {
      return left.isFolder ? -1 : 1
    }
    return left.title.localeCompare(right.title)
  })
  return unique
}

const nextUrlOf = (links: OpdsLink[]) => links.find((link) => link.rels.includes('next') && link.href)?.href

const parseAtomFeed = (xml: string, baseUrl: string): OpdsFeedPage => {
  const document = new DOMParser().parseFromString(xml, 'application/xml')
  const feed = document.documentElement
  if (!feed || feed.localName !== 'feed') {
    throw new Error('Could not read the catalog')
  }
  const entries: OpdsEntry[] = []
  for (const entry of feed.children) {
    if (entry.localName !== 'entry') {
      continue
    }
    const links = readAtomLinks(entry, baseUrl)
    const title = childText(entry, 'title')
    const author = atomAuthors(entry)
    const summary = readableSummary(childText(entry, 'summary') || childText(entry, 'content'))
    const facts = {
      coverUrl: coverFromLinks(links),
      publisher: childText(entry, 'publisher'),
      issueDate: childText(entry, 'issued') || childText(entry, 'published'),
    }
    const parsed = entryFromLinks(title, author, summary, links)
    if (parsed) {
      entries.push(applyFacts(parsed, facts))
      continue
    }
    const isBook =
      Boolean(author || facts.publisher || facts.issueDate || facts.coverUrl) ||
      links.some((link) => link.rels.some((rel) => rel.includes('acquisition')))
    if (!title || !isBook) {
      continue
    }
    const self = links.find((link) => link.href && link.rels.includes('self'))
    entries.push(applyFacts(bookEntry(title, author, summary, undefined, self?.href || childText(entry, 'id') || title), facts))
  }
  const feedLinks = readAtomLinks(feed, baseUrl)
  return {
    entries: sortEntries(entries),
    nextUrl: nextUrlOf(feedLinks),
    search: searchOf(feedLinks),
  }
}

const publicationEntry = (value: unknown, baseUrl: string) => {
  if (!isRecord(value)) {
    return undefined
  }
  const metadata = isRecord(value.metadata) ? value.metadata : {}
  const title = typeof metadata.title === 'string' ? opdsPlainText(metadata.title) : ''
  const author = jsonAuthors(metadata)
  const summary = readableSummary(typeof metadata.description === 'string' ? opdsPlainText(metadata.description) : '')
  const links = readJsonLinks(value.links, baseUrl)
  const images = readJsonLinks(value.images, baseUrl)
  const facts = {
    coverUrl: coverFromImages(images) || coverFromLinks(links),
    publisher: namedText(metadata.publisher),
    issueDate:
      namedText(metadata.published) ||
      namedText(metadata.issued) ||
      editionPublished(value.links),
  }
  const parsed = entryFromLinks(title, author, summary, links)
  if (parsed) {
    return applyFacts(parsed, facts)
  }
  if (!title) {
    return undefined
  }
  const self = links.find((link) => link.href && link.rels.includes('self'))
  return applyFacts(bookEntry(title, author, summary, undefined, self?.href || title), facts)
}

const navigationEntries = (value: unknown, baseUrl: string) => {
  if (!Array.isArray(value)) {
    return []
  }
  const entries: OpdsEntry[] = []
  for (const item of value) {
    if (!isRecord(item)) {
      continue
    }
    const links = readJsonLinks([item], baseUrl)
    const primary = links.find((link) => link.href)
    if (!primary) {
      continue
    }
    const parsed = entryFromLinks(primary.title, '', '', links)
    if (parsed && !parsed.isFolder) {
      entries.push(parsed)
      continue
    }
    if (primary.rels.includes('subsection') || isCatalogMime(primary.type) || !primary.type) {
      entries.push(folderEntry(primary.title || parsed?.title || '', '', '', parsed?.feedUrl || primary.href))
    }
  }
  return entries
}

const groupEntries = (value: unknown, baseUrl: string) => {
  if (!Array.isArray(value)) {
    return []
  }
  const entries: OpdsEntry[] = []
  for (const group of value) {
    if (!isRecord(group)) {
      continue
    }
    const metadata = isRecord(group.metadata) ? group.metadata : {}
    const title = typeof metadata.title === 'string' ? opdsPlainText(metadata.title) : ''
    const links = readJsonLinks(group.links, baseUrl)
    const catalog = links.find(
      (link) =>
        link.href &&
        isCatalogMime(link.type) &&
        !isOpenAcquisition(link) &&
        !link.rels.includes('related') &&
        !link.rels.includes('alternate'),
    )
    if (catalog) {
      entries.push(folderEntry(title || catalog.title, '', '', catalog.href))
      continue
    }
    entries.push(...navigationEntries(group.navigation, baseUrl))
    if (Array.isArray(group.publications)) {
      for (const publication of group.publications) {
        const parsed = publicationEntry(publication, baseUrl)
        if (parsed) {
          entries.push(parsed)
        }
      }
    }
  }
  return entries
}

const parseOpds2Feed = (value: unknown, baseUrl: string): OpdsFeedPage => {
  if (!isRecord(value)) {
    throw new Error('Could not read the catalog')
  }
  const entries: OpdsEntry[] = [
    ...navigationEntries(value.navigation, baseUrl),
    ...groupEntries(value.groups, baseUrl),
  ]
  if (Array.isArray(value.publications)) {
    for (const publication of value.publications) {
      const parsed = publicationEntry(publication, baseUrl)
      if (parsed) {
        entries.push(parsed)
      }
    }
  }
  const feedLinks = readJsonLinks(value.links, baseUrl)
  return {
    entries: sortEntries(entries),
    nextUrl: nextUrlOf(feedLinks),
    search: searchOf(feedLinks),
  }
}

const isJsonDocument = (value: string) => {
  const trimmed = value.trim()
  return trimmed.startsWith('{') || trimmed.startsWith('[')
}

export const parseOpdsFeed = (body: unknown, baseUrl: string): OpdsFeedPage => {
  if (typeof body === 'string') {
    if (isJsonDocument(body)) {
      return parseOpds2Feed(JSON.parse(body) as unknown, baseUrl)
    }
    return parseAtomFeed(body, baseUrl)
  }
  if (isRecord(body)) {
    return parseOpds2Feed(body, baseUrl)
  }
  throw new Error('Could not read the catalog')
}

export const parseOpenSearchTemplate = (body: string, baseUrl: string) => {
  const document = new DOMParser().parseFromString(body, 'application/xml')
  const root = document.documentElement
  if (!root || root.localName !== 'OpenSearchDescription') {
    return ''
  }
  const candidates = [...root.getElementsByTagName('*')]
    .filter((element) => element.localName === 'Url')
    .map((element) => ({
      type: element.getAttribute('type') ?? '',
      template: resolveSearchTemplate(baseUrl, element.getAttribute('template') ?? ''),
    }))
    .filter((item) => item.template.includes('{searchTerms}'))
  const preferred = candidates.find((item) => isOpdsSearchType(item.type)) ?? candidates[0]
  return preferred?.template ?? ''
}

export const opdsSearchUrl = (template: string, terms: string) => {
  const encoded = encodeURIComponent(terms.trim())
  const filled = template
    .replace(/([?&])[^=&?]*=\{[^}]+\?\}/g, '$1')
    .replaceAll('{searchTerms}', encoded)
    .replaceAll('{searchTerms?}', encoded)
    .replace(/\{[^}]+\?\}/g, '')
  return filled.replace(/\?&+/g, '?').replace(/&&+/g, '&').replace(/[?&]$/g, '')
}

export const opdsDownloadFileName = (title: string, extension: string) => {
  const normalized = extension.startsWith('.') ? extension.toLowerCase() : `.${extension.toLowerCase()}`
  const sanitized = sanitizeFileName(title).replace(/^[_.]+|[_.]+$/g, '')
  const clipped = sanitized.slice(0, FILE_NAME_LIMIT).replace(/[_.]+$/g, '')
  const base = clipped || 'book'
  if (base.toLowerCase().endsWith(normalized)) {
    return base
  }
  return `${base}${normalized}`
}

export const collapseOpdsCrumbs = (crumbs: OpdsCrumb[]): OpdsCrumbView[] => {
  if (crumbs.length <= 3) {
    return crumbs.map((crumb, index) => ({
      kind: 'crumb',
      index,
      name: crumb.name,
      current: index === crumbs.length - 1,
    }))
  }
  const last = crumbs.length - 1
  const hidden: number[] = []
  for (let index = 1; index <= last - 2; index += 1) {
    hidden.push(index)
  }
  return [
    { kind: 'crumb', index: 0, name: crumbs[0]?.name ?? '', current: false },
    { kind: 'ellipsis', indexes: hidden },
    { kind: 'crumb', index: last - 1, name: crumbs[last - 1]?.name ?? '', current: false },
    { kind: 'crumb', index: last, name: crumbs[last]?.name ?? '', current: true },
  ]
}

export const opdsCachedEntries = (cache: OpdsFolderCache | undefined) => cache?.pages.flat() ?? []

export const opdsHasMore = (cache: OpdsFolderCache | undefined) => {
  if (!cache || cache.pages.length === 0) {
    return true
  }
  return typeof cache.nextLinks[cache.pages.length - 1] === 'string'
}

export const opdsNextPageUrl = (feedUrl: string, cache: OpdsFolderCache | undefined) => {
  if (!cache || cache.pages.length === 0) {
    return feedUrl
  }
  return cache.nextLinks[cache.pages.length - 1]
}

export const storeOpdsFolderPage = (
  cache: OpdsFolderCache | undefined,
  page: OpdsFeedPage,
): OpdsFolderCache => {
  const current = cache ?? { pages: [], nextLinks: [] }
  return {
    pages: [...current.pages, page.entries],
    nextLinks: [...current.nextLinks, page.nextUrl],
    search: current.search ?? page.search,
  }
}
