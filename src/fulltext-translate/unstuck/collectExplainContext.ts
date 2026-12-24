import type { Reader } from '@foxycape/core/kernal'
import { getTextOffsetInElement } from '@foxycape/core/kernal/html/selection'
import { createSelectionCitation, type DocumentCitation } from '@/ai/chat'
import type { IOwner } from '@/identity/IOwner'
import { getSimpleId } from '@/reader-api/getSimpleId'
import type { Resource } from '@/resource'
import type { IStorage } from '@/storage/IStorage'
import {
  loadReadingOrientation,
  type ReadingOrientationPorts,
} from '@/fulltext-translate/readingBackground/readingBackground'
import { clipCurrentSentence, clipNearbyText, type ExplainPassageBookContext } from './explainPassage'

const pickText = (...values: Array<string | undefined>) => {
  for (const value of values) {
    const text = value?.trim()
    if (text) {
      return text
    }
  }
  return ''
}

export const pickBookBlurb = (resource?: Resource | null, fileDescription?: string) => ({
  abstract: pickText(resource?.abstract, resource?.aiMetadata?.abstract, fileDescription),
  backgroundInfo: pickText(resource?.backgroundInfo, resource?.aiMetadata?.backgroundInfo),
})

/** Shelf metadata wins, then a generated reading background, then the file description. */
export const chooseExplainBlurb = (
  resource: Resource | null | undefined,
  fileDescription: string | undefined,
  stored: { abstract: string; backgroundInfo: string },
) => {
  const metadata = pickBookBlurb(resource)
  if (metadata.abstract || metadata.backgroundInfo) {
    return metadata
  }
  if (stored.abstract || stored.backgroundInfo) {
    return stored
  }
  return {
    abstract: fileDescription?.trim() ?? '',
    backgroundInfo: '',
  }
}

export type ExplainContextPorts = ReadingOrientationPorts & {
  storage: Pick<IStorage, 'resource' | 'readingBackground'>
  owner: IOwner
}

const withReadingOrientation = async (
  ports: ExplainContextPorts | undefined,
  simpleId: string | undefined,
  resource: Resource | null | undefined,
  fileDescription?: string,
) => {
  const metadata = pickBookBlurb(resource)
  if (metadata.abstract || metadata.backgroundInfo) {
    return metadata
  }
  return chooseExplainBlurb(resource, fileDescription, await loadReadingOrientation(ports, simpleId))
}

const loadBookshelfResource = async (
  ports: ExplainContextPorts | undefined,
  simpleId?: string,
): Promise<Resource | undefined> => {
  const id = simpleId?.trim()
  if (!id || !ports) {
    return undefined
  }
  try {
    const ownerId = await ports.owner.getOwnerId()
    if (!ownerId) {
      return undefined
    }
    return await ports.storage.resource.getBySimpleId(ownerId, id)
  } catch {
    return undefined
  }
}

type NavPointLike = {
  url?: string
  title?: string
}

type NavPointProviderLike = {
  getNavPoint?: (
    url: string,
    target: Element | number,
    symbolType: 'char',
  ) => Promise<NavPointLike | null | undefined>
  getCurrentNavPoint?: () => Promise<NavPointLike | null | undefined>
}

export type SelectionNav = {
  navUrl?: string
  navTitle?: string
}

const pickNav = (point: NavPointLike | null | undefined): SelectionNav => {
  const navUrl = point?.url?.trim() || undefined
  const navTitle = point?.title?.trim() || undefined
  if (!navUrl && !navTitle) {
    return {}
  }
  return { navUrl, navTitle }
}

const rangeStartElement = (range: Range | null): Element | undefined => {
  if (!range) {
    return undefined
  }
  const node = range.startContainer
  if (node.nodeType === Node.ELEMENT_NODE) {
    return node as Element
  }
  return node.parentElement ?? undefined
}

/** TOC entry for a selection. Falls back to the visible chapter when the range cannot be resolved. */
export const resolveSelectionNav = async (input: {
  reader: Reader
  range: Range | null
  url?: string
  pageNumber?: number
}): Promise<SelectionNav> => {
  const renderer = input.reader.getRenderer() as
    | { navPointProvider?: NavPointProviderLike }
    | undefined
  const provider = renderer?.navPointProvider
  if (!provider) {
    return {}
  }
  const startElement = rangeStartElement(input.range)
  const pageNumber = Number.isFinite(input.pageNumber) ? input.pageNumber : undefined
  const target = startElement ?? pageNumber
  const url = input.url?.trim()
  if (url && target != null && provider.getNavPoint) {
    try {
      const nav = pickNav(await provider.getNavPoint(url, target, 'char'))
      if (nav.navUrl || nav.navTitle) {
        return nav
      }
    } catch {
      // The visible chapter is still a usable label.
    }
  }
  try {
    return pickNav(await provider.getCurrentNavPoint?.())
  } catch {
    return {}
  }
}

const passageContextFromPlainText = (text: string, start?: number, end?: number) => {
  if (!hasTextOffsets(start, end)) {
    return { nearbyText: '', currentSentence: '' }
  }
  return {
    nearbyText: clipNearbyText(text, start, end),
    currentSentence: clipCurrentSentence(text, start, end),
  }
}

const resolvePassageContext = (range: Range | null, contentRoot?: Element | null) => {
  const root =
    contentRoot ?? (range?.startContainer.ownerDocument?.body as Element | undefined)
  if (!range || !root) {
    return { nearbyText: '', currentSentence: '' }
  }
  const start = getTextOffsetInElement(root, range.startContainer, range.startOffset)
  const end = getTextOffsetInElement(root, range.endContainer, range.endOffset)
  return passageContextFromPlainText(root.textContent ?? '', start, end)
}

const resolveContentDocument = (reader: Reader, range: Range | null) => {
  const renderer = reader.getRenderer()
  const docs = renderer?.getLoadedDocuments?.() ?? renderer?.getDocuments?.() ?? []
  const ownerDocument = range?.startContainer.ownerDocument
  const doc =
    docs.find((item) => item.getContentContainer()?.ownerDocument === ownerDocument) ??
    renderer?.getFirstVisibleDocument?.()
  const contentRoot =
    doc && typeof doc.getContentContainer === 'function' ? doc.getContentContainer() : undefined
  return { doc, contentRoot }
}

const resolveFileIndex = async (reader: Reader, url?: string) => {
  if (!url) {
    return undefined
  }
  try {
    const documents = await reader.getFileParser()?.getTextDocuments()
    const index = documents?.findIndex((item) => item.url === url)
    return index != null && index >= 0 ? index : undefined
  } catch {
    return undefined
  }
}

export type StoredPassageLocation = {
  simpleId: string
  url?: string
  startTextOffset?: number
  endTextOffset?: number
  navTitle?: string
  resourceTitle?: string
}

type LoadedContentDocument = {
  url?: string
  getContentContainer?: () => Element | null | undefined
}

const hasTextOffsets = (
  start?: number,
  end?: number,
): start is number =>
  start != null && end != null && Number.isFinite(start) && Number.isFinite(end) && end >= start

const passageContextFromLoadedDocument = (reader: Reader, location: StoredPassageLocation) => {
  const url = location.url?.trim()
  if (!url) {
    return { nearbyText: '', currentSentence: '' }
  }
  const renderer = reader.getRenderer()
  const docs = (renderer?.getLoadedDocuments?.() ??
    renderer?.getDocuments?.() ??
    []) as LoadedContentDocument[]
  const contentRoot = docs.find((item) => item.url === url)?.getContentContainer?.()
  if (!contentRoot) {
    return { nearbyText: '', currentSentence: '' }
  }
  return passageContextFromPlainText(
    contentRoot.textContent ?? '',
    location.startTextOffset,
    location.endTextOffset,
  )
}

const passageContextFromFile = async (reader: Reader, location: StoredPassageLocation) => {
  const url = location.url?.trim()
  if (!url) {
    return { nearbyText: '', currentSentence: '' }
  }
  try {
    const documents = await reader.getFileParser()?.getTextDocuments()
    const text = await documents?.find((item) => item.url === url)?.getPlaintext()
    return passageContextFromPlainText(text ?? '', location.startTextOffset, location.endTextOffset)
  } catch {
    return { nearbyText: '', currentSentence: '' }
  }
}

/** Book context for a saved explain or lookup row. Nearby text is omitted when the chapter text cannot be read. */
export const restoreStoredBookContext = async (
  ports: ExplainContextPorts | undefined,
  reader: Reader | null,
  location: StoredPassageLocation,
): Promise<ExplainPassageBookContext> => {
  const context = reader?.context
  const sameBook = !!reader && getSimpleId(reader) === location.simpleId.trim()
  const resource = await loadBookshelfResource(ports, location.simpleId)
  const blurb = await withReadingOrientation(
    ports,
    location.simpleId,
    resource,
    sameBook ? context?.metadata?.description : undefined,
  )
  const contextAuthor = sameBook
    ? (context?.metadata?.author ?? []).filter(Boolean).join(' / ')
    : ''
  let nearbyText = ''
  let currentSentence = ''
  if (reader) {
    const loaded = passageContextFromLoadedDocument(reader, location)
    nearbyText = loaded.nearbyText
    currentSentence = loaded.currentSentence
    if (!nearbyText && !currentSentence) {
      const fromFile = await passageContextFromFile(reader, location)
      nearbyText = fromFile.nearbyText
      currentSentence = fromFile.currentSentence
    }
  }
  return {
    bookTitle: pickText(
      location.resourceTitle,
      sameBook ? context?.getTitle?.() : undefined,
      resource?.title,
    ),
    author: pickText(contextAuthor, resource?.author),
    chapterTitle: location.navTitle?.trim() || '',
    bookLanguage: sameBook ? pickText(context?.metadata?.language) : '',
    abstract: blurb.abstract,
    backgroundInfo: blurb.backgroundInfo,
    nearbyText,
    currentSentence,
  }
}

export const collectExplainContext = async (
  ports: ExplainContextPorts | undefined,
  input: {
  reader: Reader
  passage: string
  range: Range | null
  untitledTitle: string
}): Promise<{
  book: ExplainPassageBookContext
  citation?: DocumentCitation
}> => {
  const context = input.reader.context
  const { doc, contentRoot } = resolveContentDocument(input.reader, input.range)
  const resource = await loadBookshelfResource(ports, context?.id)
  const blurb = await withReadingOrientation(
    ports,
    context?.id,
    resource,
    context?.metadata?.description,
  )
  const renderer = input.reader.getRenderer()
  const currentPage =
    renderer && 'currentPage' in renderer
      ? Number((renderer as { currentPage?: number }).currentPage)
      : undefined
  const offsets =
    input.range && contentRoot
      ? {
          startTextOffset: getTextOffsetInElement(
            contentRoot,
            input.range.startContainer,
            input.range.startOffset,
          ),
          endTextOffset: getTextOffsetInElement(
            contentRoot,
            input.range.endContainer,
            input.range.endOffset,
          ),
        }
      : {}
  const bookTitle = context?.getTitle?.()?.trim() || ''
  const pageNumber = Number.isFinite(currentPage) ? currentPage : undefined
  const nav = await resolveSelectionNav({
    reader: input.reader,
    range: input.range,
    url: doc?.url,
    pageNumber,
  })
  const passageContext = resolvePassageContext(input.range, contentRoot)
  return {
    book: {
      bookTitle,
      author: (context?.metadata?.author ?? []).filter(Boolean).join(' / '),
      chapterTitle: nav.navTitle ?? '',
      bookLanguage: pickText(context?.metadata?.language),
      abstract: blurb.abstract,
      backgroundInfo: blurb.backgroundInfo,
      nearbyText: passageContext.nearbyText,
      currentSentence: passageContext.currentSentence,
    },
    citation: createSelectionCitation({
      simpleId: getSimpleId(input.reader),
      resourceTitle: bookTitle || input.untitledTitle,
      url: doc?.url,
      selectedText: input.passage,
      pageNumber,
      fileIndex: await resolveFileIndex(input.reader, doc?.url),
      navPointTitle: nav.navTitle,
      navUrl: nav.navUrl,
      ...offsets,
    }),
  }
}
