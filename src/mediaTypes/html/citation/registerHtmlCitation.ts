import { FileLocation, type Reader } from '@foxycape/core/kernal'
import { getElementIndex } from '@foxycape/core/kernal/html/finder'
import { getTextOffsetInElement } from '@foxycape/core/kernal/html/selection'
import type { IHtmlDocument } from '@foxycape/core/mediaTypes/html/renderer/IHtmlDocument'
import { registerCitationGoto } from '@/reader-api/citationGoto'
import type { DocumentCitation } from '@/storage/models/citation'
import { isHtmlRenderer } from '@/mediaTypes/html/isHtmlRenderer'
import { playHtmlContentRangeGotoAnimation } from '@/mediaTypes/html/marker/htmlMarkLocation'
import { rangeToReflowableContentRange } from '@/mediaTypes/html/marker/HtmlTextHighlighter'
import {
  charOffsetsToRange,
  remapOffsetsToLiveText,
  resolveRangeAnchorElement,
} from '@/mediaTypes/html/search/htmlSearchRange'

/** Build a FileLocation that HtmlElementLocator will not treat as chapter start. */
export const buildHtmlCitationLocation = (
  url: string,
  root: Element,
  citation: Pick<DocumentCitation, 'startTextOffset' | 'endTextOffset' | 'snippet'>,
) => {
  const start = Math.max(0, citation.startTextOffset ?? 0)
  const end = Math.max(start, citation.endTextOffset ?? start)
  const mapped = remapOffsetsToLiveText(
    root.textContent ?? '',
    start,
    end - start,
    citation.snippet,
  )
  const range = charOffsetsToRange(root, mapped.start, Math.max(1, mapped.length))
  const location = new FileLocation(url, 1, 'ratio')
  location.from = 'search'
  location.storeCurrent = true
  location.scrollIntoViewIfNeeded = true
  location.text = citation.snippet
  const anchor = range ? resolveRangeAnchorElement(range) : null
  if (range && anchor) {
    location.tagName = anchor.tagName
    location.tagIndex = getElementIndex(root, anchor)
    location.textOffset = getTextOffsetInElement(anchor, range.startContainer, range.startOffset)
  } else {
    location.unit = 'symbol'
    location.symbolType = 'char'
    location.current = start
  }
  return { location, range }
}

const gotoHtmlImageCitation = async (
  reader: Reader,
  citation: DocumentCitation,
  url: string,
) => {
  const location = new FileLocation(url)
  location.tagName = citation.tagName
  location.tagIndex = citation.tagIndex
  location.offsetTop = 10
  location.precise = true
  location.storeCurrent = true
  location.from = 'search'
  await reader.goto(location)
  return true
}

export const gotoHtmlCitation = async (
  reader: Reader,
  citation: DocumentCitation,
  url?: string,
): Promise<boolean> => {
  if (!url) {
    return false
  }
  if (citation.tagName) {
    return gotoHtmlImageCitation(reader, citation, url)
  }
  const renderer = reader.getRenderer()
  if (!isHtmlRenderer(renderer)) {
    return false
  }
  let doc = renderer.getDocument(url) as IHtmlDocument | undefined
  if (!doc) {
    const warmup = new FileLocation(url, 1, 'ratio')
    warmup.suppressScroll = true
    await reader.goto(warmup)
    doc = renderer.getDocument(url) as IHtmlDocument | undefined
  }
  if (!doc) {
    return false
  }
  await doc.load()
  const root = doc.getContentContainer()
  if (!root) {
    return false
  }
  const { location, range } = buildHtmlCitationLocation(url, root, citation)
  await reader.goto(location)
  const contentRange = range ? rangeToReflowableContentRange(range, root) : undefined
  if (contentRange) {
    playHtmlContentRangeGotoAnimation(renderer, {
      markId: `cite-${citation.id}`,
      url,
      contentRange,
    })
  }
  return true
}

let registered = false

export const registerHtmlCitationGoto = () => {
  if (registered) {
    return
  }
  registered = true
  registerCitationGoto<DocumentCitation>({
    supports: (reader) => isHtmlRenderer(reader.getRenderer()),
    goto: gotoHtmlCitation,
  })
}
