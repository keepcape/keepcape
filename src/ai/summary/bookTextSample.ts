/** Flattened titles must be greater than this count to treat the TOC as useful. */
export const AI_METADATA_USEFUL_TOC_MIN_COUNT = 10
export const AI_METADATA_TOC_MAX_CHARS = 4_000
export const AI_METADATA_WITH_TOC_PREFIX = 7_000
export const AI_METADATA_WITH_TOC_SUFFIX = 3_000
export const AI_METADATA_NO_TOC_PREFIX = 20_000
export const AI_METADATA_NO_TOC_MID = 10_000
export const AI_METADATA_NO_TOC_SUFFIX = 10_000
export const AI_METADATA_SUMMARY_PREFIX = 30_000
export const AI_METADATA_SUMMARY_SUFFIX = 10_000

export type AiMetadataNavOutlineNode = {
  title?: string
  children?: AiMetadataNavOutlineNode[]
}

export type AiMetadataBookTextMode = 'summaries' | 'with-toc' | 'no-toc'

export type AiMetadataBookTextSample = {
  text: string
  clipped: boolean
  mode: AiMetadataBookTextMode
}

export const flattenNavOutlineTitles = (
  nodes: readonly AiMetadataNavOutlineNode[] | undefined,
  depth = 0,
): string[] => {
  if (!nodes?.length) {
    return []
  }
  const titles: string[] = []
  for (const node of nodes) {
    const title = node.title?.trim() ?? ''
    if (title) {
      titles.push(depth > 0 ? `${'  '.repeat(depth)}${title}` : title)
    }
    if (node.children?.length) {
      titles.push(...flattenNavOutlineTitles(node.children, depth + 1))
    }
  }
  return titles
}

export const isUsefulAiMetadataToc = (titles: readonly string[]) =>
  titles.filter((title) => title.trim()).length > AI_METADATA_USEFUL_TOC_MIN_COUNT

export const formatNavOutline = (titles: readonly string[]) => {
  const lines = titles.map((title) => title.trimEnd()).filter((title) => title.trim())
  if (!lines.length) {
    return ''
  }
  let body = lines.join('\n')
  if (body.length > AI_METADATA_TOC_MAX_CHARS) {
    body = body.slice(0, AI_METADATA_TOC_MAX_CHARS)
  }
  return `**Table of contents (${lines.length} items):**\n${body}`
}

const clipEnds = (raw: string, prefix: number, suffix: number) => {
  if (raw.length <= prefix + suffix) {
    return { text: raw, clipped: false }
  }
  return {
    text: `${raw.slice(0, prefix)}\n\n${raw.slice(-suffix)}`,
    clipped: true,
  }
}

const takeMidWindow = (raw: string, bodyStart: number, bodyEnd: number, ratio: number, size: number) => {
  const bodyLen = bodyEnd - bodyStart
  if (bodyLen <= 0 || size <= 0) {
    return ''
  }
  if (bodyLen <= size) {
    return raw.slice(bodyStart, bodyEnd)
  }
  const center = bodyStart + Math.floor(bodyLen * ratio)
  const start = Math.min(Math.max(bodyStart, center - Math.floor(size / 2)), bodyEnd - size)
  return raw.slice(start, start + size)
}

const sampleNoTocText = (raw: string) => {
  const budget =
    AI_METADATA_NO_TOC_PREFIX + AI_METADATA_NO_TOC_MID * 2 + AI_METADATA_NO_TOC_SUFFIX
  if (raw.length <= budget) {
    return { text: raw, clipped: false }
  }
  const head = raw.slice(0, AI_METADATA_NO_TOC_PREFIX)
  const tail = raw.slice(-AI_METADATA_NO_TOC_SUFFIX)
  const bodyStart = AI_METADATA_NO_TOC_PREFIX
  const bodyEnd = raw.length - AI_METADATA_NO_TOC_SUFFIX
  const mid1 = takeMidWindow(raw, bodyStart, bodyEnd, 1 / 3, AI_METADATA_NO_TOC_MID)
  const mid2 = takeMidWindow(raw, bodyStart, bodyEnd, 2 / 3, AI_METADATA_NO_TOC_MID)
  return {
    text: [
      `--- beginning ---\n${head}`,
      `--- around 1/3 ---\n${mid1}`,
      `--- around 2/3 ---\n${mid2}`,
      `--- ending ---\n${tail}`,
    ].join('\n\n'),
    clipped: true,
  }
}

export const sampleBookTextForMetadata = (text: string, mode: AiMetadataBookTextMode): AiMetadataBookTextSample => {
  const raw = text.trim()
  if (mode === 'summaries') {
    return { ...clipEnds(raw, AI_METADATA_SUMMARY_PREFIX, AI_METADATA_SUMMARY_SUFFIX), mode }
  }
  if (mode === 'with-toc') {
    return { ...clipEnds(raw, AI_METADATA_WITH_TOC_PREFIX, AI_METADATA_WITH_TOC_SUFFIX), mode }
  }
  return { ...sampleNoTocText(raw), mode }
}

export const resolveAiMetadataBookTextMode = (input: {
  fromSummaries: boolean
  tocTitles: readonly string[]
}): AiMetadataBookTextMode => {
  if (input.fromSummaries) {
    return 'summaries'
  }
  return isUsefulAiMetadataToc(input.tocTitles) ? 'with-toc' : 'no-toc'
}

const describeSampledBody = (input: {
  mode: AiMetadataBookTextMode
  clipped: boolean
  length: number
  partCount: number
}) => {
  if (input.mode === 'summaries') {
    if (!input.clipped) {
      return `**Chapter summaries (${input.partCount} parts, ${input.length} characters):**`
    }
    return `**Chapter summaries (${input.partCount} parts; first ${AI_METADATA_SUMMARY_PREFIX} and last ${AI_METADATA_SUMMARY_SUFFIX} of ${input.length} characters):**`
  }
  if (!input.clipped) {
    return `**Document text (${input.length} characters):**`
  }
  if (input.mode === 'with-toc') {
    return `**Document text (first ${AI_METADATA_WITH_TOC_PREFIX} and last ${AI_METADATA_WITH_TOC_SUFFIX} of ${input.length} characters):**`
  }
  return `**Document text (first ${AI_METADATA_NO_TOC_PREFIX}, two ${AI_METADATA_NO_TOC_MID}-character middle windows, last ${AI_METADATA_NO_TOC_SUFFIX} of ${input.length} characters):**`
}

export const buildAiMetadataDocumentSection = (input: {
  text: string
  fromSummaries: boolean
  partCount: number
  tocTitles: readonly string[]
}) => {
  const length = input.text.trim().length
  const mode = resolveAiMetadataBookTextMode(input)
  const sampled = sampleBookTextForMetadata(input.text, mode)
  const tocBlock = formatNavOutline(input.tocTitles)
  const body = `${describeSampledBody({
    mode,
    clipped: sampled.clipped,
    length,
    partCount: input.partCount,
  })}\n${sampled.text}`
  return tocBlock ? `${tocBlock}\n\n${body}` : body
}
