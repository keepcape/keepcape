import type { IFileParser, TextFormatOptions } from '@foxycape/core/kernal'
import { getByteLength } from '@foxycape/core/kernal/common/text'
import { splitText, type TextSegment } from '@foxycape/core/kernal/services/text/splitter'
import type { ITextBuilder, NavPointSection } from '@/services/texts/ITextBuilder'

export const MAX_SINGLE_NODE_BYTES = 20000
export const MIN_SIBLING_MERGE_BATCH_BYTES = 15000
export const MAX_SIBLING_MERGE_BATCH_BYTES = 20000
export const SPLIT_LEAF_MIN_BYTES = 30000
export const SPLIT_LEAF_MAX_BYTES = 40000

export interface NavSummaryJobMeta {
  textLength: number
  title: string
  navPointUrl: string
  startFileIndex: number
  startOffset: number
  endFileIndex: number
  endOffset: number
}

export interface NavSummaryLlmJob {
  text: string
  meta: NavSummaryJobMeta
}

export const combineTitlePrefix = (ancestor: string, selfTitle: string | undefined): string => {
  const prefix = (ancestor ?? '').trim()
  const title = (selfTitle ?? '').trim()
  if (prefix && title) {
    return `${prefix} / ${title}`
  }
  return title || prefix
}

export const calcSplitCharBoundsFromByteBudget = (
  content: string,
  minBytes: number,
  maxBytes: number,
): { minCharCount: number; maxCharCount: number } => {
  const charCount = content.length
  if (charCount === 0) {
    return { minCharCount: minBytes, maxCharCount: maxBytes }
  }
  const ratio = getByteLength(content) / charCount
  return {
    minCharCount: Math.max(1, Math.floor(minBytes / ratio)),
    maxCharCount: Math.max(1, Math.floor(maxBytes / ratio)),
  }
}

export const splitContent = (content: string): TextSegment[] => {
  const { minCharCount, maxCharCount } = calcSplitCharBoundsFromByteBudget(
    content,
    SPLIT_LEAF_MIN_BYTES,
    SPLIT_LEAF_MAX_BYTES,
  )
  return splitText(content, {
    minChars: minCharCount,
    maxChars: maxCharCount,
    forceSplitChars: maxCharCount,
    separators: ['.', '?', '!', '。', '？', '！'],
    preferCTRL: true,
  })
}

const navPointJobMeta = (
  section: NavPointSection,
  textLength: number,
  titlePrefix = '',
): NavSummaryJobMeta => ({
  textLength,
  title: combineTitlePrefix(titlePrefix, section.startNavPonit?.title),
  navPointUrl: section.startNavPonit?.url ?? '',
  startFileIndex: section.startFileIndex ?? 0,
  startOffset: section.startTextOffset ?? 0,
  endFileIndex: section.endFileIndex ?? 0,
  endOffset: section.endTextOffset ?? 0,
})

const buildNavConcatLayout = async (
  section: NavPointSection,
  fileParser: IFileParser,
  textBuilder: ITextBuilder,
  options: TextFormatOptions,
): Promise<{
  pieces: { fileIndex: number; startInFile: number; length: number }[]
  newlineBetweenPieces: boolean
  concatLength: number
}> => {
  const startIndex = section.startFileIndex ?? 0
  const endIndex = section.endFileIndex ?? 0
  const startOffset = section.startTextOffset ?? 0
  const endOffset = section.endTextOffset ?? 0
  const spineFiles = await fileParser.getSpineFiles()

  if (startIndex === endIndex) {
    const length = Math.max(0, endOffset - startOffset)
    return {
      pieces: [{ fileIndex: startIndex, startInFile: startOffset, length }],
      newlineBetweenPieces: false,
      concatLength: length,
    }
  }

  const firstFull = await textBuilder.getSpineText(spineFiles[startIndex].url, options)
  const pieces: { fileIndex: number; startInFile: number; length: number }[] = [
    { fileIndex: startIndex, startInFile: startOffset, length: Math.max(0, firstFull.length - startOffset) },
  ]
  for (let i = startIndex + 1; i < endIndex; i++) {
    const spineText = await textBuilder.getSpineText(spineFiles[i].url, options)
    pieces.push({ fileIndex: i, startInFile: 0, length: spineText.length })
  }
  pieces.push({ fileIndex: endIndex, startInFile: 0, length: endOffset })

  const newlineBetweenPieces = !!options
  const concatLength =
    pieces.reduce((sum, piece) => sum + piece.length, 0) + (newlineBetweenPieces ? pieces.length - 1 : 0)
  return { pieces, newlineBetweenPieces, concatLength }
}

const mapLinearIndexToFile = (
  linear: number,
  pieces: { fileIndex: number; startInFile: number; length: number }[],
  newlineBetween: boolean,
  concatTextLength: number,
): { fileIndex: number; offset: number } => {
  if (linear <= 0) {
    const first = pieces[0]
    return { fileIndex: first.fileIndex, offset: first.startInFile }
  }
  if (linear >= concatTextLength) {
    const last = pieces[pieces.length - 1]
    return { fileIndex: last.fileIndex, offset: last.startInFile + last.length }
  }
  let position = 0
  for (let i = 0; i < pieces.length; i++) {
    const piece = pieces[i]
    if (linear < position + piece.length) {
      return { fileIndex: piece.fileIndex, offset: piece.startInFile + (linear - position) }
    }
    position += piece.length
    if (i < pieces.length - 1 && newlineBetween) {
      if (linear === position) {
        const next = pieces[i + 1]
        return { fileIndex: next.fileIndex, offset: next.startInFile }
      }
      position += 1
    }
  }
  const last = pieces[pieces.length - 1]
  return { fileIndex: last.fileIndex, offset: last.startInFile + last.length }
}

const buildChunkMetaForSplitSegment = async (
  section: NavPointSection,
  segment: TextSegment,
  chunkText: string,
  fileParser: IFileParser,
  textBuilder: ITextBuilder,
  options: TextFormatOptions,
  rawNavText: string,
  titlePrefix = '',
): Promise<NavSummaryJobMeta> => {
  const startIndex = section.startFileIndex ?? 0
  const endIndex = section.endFileIndex ?? 0
  const displayTitle = combineTitlePrefix(titlePrefix, section.startNavPonit?.title)
  const navPointUrl = section.startNavPonit?.url ?? ''

  if (startIndex === endIndex) {
    const startOffset = section.startTextOffset ?? 0
    return {
      textLength: chunkText.length,
      title: displayTitle,
      navPointUrl,
      startFileIndex: startIndex,
      startOffset: startOffset + segment.offset,
      endFileIndex: endIndex,
      endOffset: startOffset + segment.offset + segment.length,
    }
  }

  const { pieces, newlineBetweenPieces } = await buildNavConcatLayout(section, fileParser, textBuilder, options)
  const startPos = mapLinearIndexToFile(segment.offset, pieces, newlineBetweenPieces, rawNavText.length)
  const endPos = mapLinearIndexToFile(segment.offset + segment.length, pieces, newlineBetweenPieces, rawNavText.length)
  return {
    textLength: chunkText.length,
    title: displayTitle,
    navPointUrl,
    startFileIndex: startPos.fileIndex,
    startOffset: startPos.offset,
    endFileIndex: endPos.fileIndex,
    endOffset: endPos.offset,
  }
}

const splitNavTextJobs = async (
  rawNavText: string,
  section: NavPointSection,
  fileParser: IFileParser,
  textBuilder: ITextBuilder,
  options: TextFormatOptions,
  titlePrefix = '',
): Promise<NavSummaryLlmJob[]> => {
  const jobs: NavSummaryLlmJob[] = []
  for (const segment of splitContent(rawNavText)) {
    const chunk = (segment.text ?? '').trim()
    if (!chunk) {
      continue
    }
    jobs.push({
      text: chunk,
      meta: await buildChunkMetaForSplitSegment(
        section,
        segment,
        chunk,
        fileParser,
        textBuilder,
        options,
        rawNavText,
        titlePrefix,
      ),
    })
  }
  return jobs
}

const mergedNavMetaFromJobs = (jobs: NavSummaryLlmJob[]): NavSummaryJobMeta => {
  if (jobs.length === 0) {
    return {
      textLength: 0,
      title: '',
      navPointUrl: '',
      startFileIndex: 0,
      startOffset: 0,
      endFileIndex: 0,
      endOffset: 0,
    }
  }
  const first = jobs[0].meta
  const last = jobs[jobs.length - 1].meta
  const titles = jobs.map((job) => job.meta.title).filter(Boolean)
  return {
    textLength: jobs.map((job) => job.text).join('\n\n').length,
    title: titles.join(' / '),
    navPointUrl: first.navPointUrl,
    startFileIndex: first.startFileIndex,
    startOffset: first.startOffset,
    endFileIndex: last.endFileIndex,
    endOffset: last.endOffset,
  }
}

const mergeSiblingChildJobs = async (
  children: NavPointSection[],
  fileParser: IFileParser,
  textBuilder: ITextBuilder,
  options: TextFormatOptions,
  childTitlePrefix = '',
): Promise<NavSummaryLlmJob[]> => {
  const out: NavSummaryLlmJob[] = []
  let buffer: NavSummaryLlmJob[] = []

  const bufferBytes = () => buffer.reduce((sum, job) => sum + getByteLength(job.text), 0)
  const flushBuffer = () => {
    if (buffer.length === 0) {
      return
    }
    if (buffer.length === 1) {
      out.push(buffer[0])
    } else {
      out.push({
        text: buffer.map((job) => job.text).join('\n\n').trim(),
        meta: mergedNavMetaFromJobs(buffer),
      })
    }
    buffer = []
  }

  const pushJob = (job: NavSummaryLlmJob) => {
    const bytes = getByteLength(job.text)
    if (buffer.length === 0) {
      if (bytes >= MIN_SIBLING_MERGE_BATCH_BYTES) {
        out.push(job)
      } else {
        buffer.push(job)
      }
      return
    }
    if (bufferBytes() + bytes <= MAX_SIBLING_MERGE_BATCH_BYTES) {
      buffer.push(job)
      if (bufferBytes() >= MIN_SIBLING_MERGE_BATCH_BYTES) {
        flushBuffer()
      }
      return
    }
    flushBuffer()
    if (bytes >= MIN_SIBLING_MERGE_BATCH_BYTES) {
      out.push(job)
    } else {
      buffer.push(job)
    }
  }

  for (const child of children) {
    const subJobs = await collectNavSummaryJobs(child, fileParser, textBuilder, options, childTitlePrefix)
    if (subJobs.length === 0) {
      continue
    }
    if (subJobs.length > 1) {
      flushBuffer()
      out.push(...subJobs)
      continue
    }
    pushJob(subJobs[0])
  }
  flushBuffer()
  return out
}

export const collectNavSummaryJobs = async (
  section: NavPointSection,
  fileParser: IFileParser,
  textBuilder: ITextBuilder,
  options: TextFormatOptions,
  titlePrefix = '',
): Promise<NavSummaryLlmJob[]> => {
  const rawNavText = section.text ?? ''
  const trimmed = rawNavText.trim()
  const byteLength = trimmed ? getByteLength(trimmed) : 0
  const children = section.children ?? []
  const prefixForChildren = combineTitlePrefix(titlePrefix, section.startNavPonit?.title)

  if (trimmed && byteLength <= MAX_SINGLE_NODE_BYTES) {
    if (!children.length) {
      return [{ text: trimmed, meta: navPointJobMeta(section, section.text?.length ?? 0, titlePrefix) }]
    }
    return mergeSiblingChildJobs(children, fileParser, textBuilder, options, prefixForChildren)
  }

  if (!trimmed) {
    if (!children.length) {
      return []
    }
    return mergeSiblingChildJobs(children, fileParser, textBuilder, options, prefixForChildren)
  }

  if (!children.length) {
    return splitNavTextJobs(rawNavText, section, fileParser, textBuilder, options, titlePrefix)
  }

  return mergeSiblingChildJobs(children, fileParser, textBuilder, options, prefixForChildren)
}
