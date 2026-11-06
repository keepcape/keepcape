import type { ITextBuilder, SpineTextResult } from '@/services/texts/ITextBuilder'
import type { SerializedLocation } from './types'

export const RECAP_MAX_CHARS = 10_000
export const HOOK_SOURCE_CHARS = 1_200

export type SpinePoint = {
  fileIndex: number
  offset: number
}

export const resolveSpinePoint = async (
  builder: ITextBuilder,
  location: SerializedLocation,
): Promise<SpinePoint> => {
  const file = await builder.getSpineText(location.url || '0')
  const length = file.length
  const fileIndex = file.fileIndex
  let offset = 0
  if (typeof location.textOffset === 'number' && Number.isFinite(location.textOffset)) {
    offset = location.textOffset
  } else if (location.unit === 'page' && typeof location.current === 'number') {
    const total = location.total && location.total > 0 ? location.total : 1
    offset = Math.floor((Math.max(0, location.current) / total) * length)
  } else if (typeof location.current === 'number' && Number.isFinite(location.current)) {
    const ratio = location.unit === 'ratio' || location.current <= 1 ? location.current : 0
    offset = Math.floor(Math.min(1, Math.max(0, ratio)) * length)
  }
  return {
    fileIndex,
    offset: Math.max(0, Math.min(Math.floor(offset), Math.max(0, length))),
  }
}

export const orderPoints = (start: SpinePoint, end: SpinePoint) => {
  if (start.fileIndex < end.fileIndex) {
    return { start, end }
  }
  if (start.fileIndex > end.fileIndex) {
    return { start: end, end: start }
  }
  if (start.offset <= end.offset) {
    return { start, end }
  }
  return { start: end, end: start }
}

export const trimRecapText = (text: string, max = RECAP_MAX_CHARS) => {
  const trimmed = text.replace(/\s+/g, ' ').trim()
  if (trimmed.length <= max) {
    return trimmed
  }
  return trimmed.slice(trimmed.length - max).trim()
}

export const advanceSpinePoint = (
  spines: readonly SpineTextResult[],
  from: SpinePoint,
  chars: number,
): SpinePoint => {
  if (spines.length === 0 || chars <= 0) {
    return from
  }
  let remaining = chars
  let fileIndex = Math.max(0, Math.min(from.fileIndex, spines.length - 1))
  let offset = Math.max(0, from.offset)
  while (remaining > 0 && fileIndex < spines.length) {
    const length = spines[fileIndex]?.length ?? 0
    const available = Math.max(0, length - offset)
    if (available >= remaining) {
      return { fileIndex, offset: offset + remaining }
    }
    remaining -= available
    fileIndex += 1
    offset = 0
  }
  const last = spines[spines.length - 1]
  return {
    fileIndex: Math.max(0, spines.length - 1),
    offset: last?.length ?? 0,
  }
}
