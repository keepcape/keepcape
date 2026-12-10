import { computeUniqueId } from '@foxycape/core/kernal/common/uuid'
import type { FixedContentRange, ReflowableContentRange } from '@foxycape/core/kernal/ContentRange'

export const computeHtmlPositionMarkId = (
  simpleId: string,
  url: string,
  contentRange: ReflowableContentRange,
  text: string,
  imageUrl?: string,
): string => {
  const key = `${url}|${contentRange.start.tagName}:${contentRange.start.tagIndex}:${contentRange.start.textOffset}|${contentRange.end.tagName}:${contentRange.end.tagIndex}:${contentRange.end.textOffset}|${text}|${imageUrl ?? ''}`
  return computeUniqueId(`${simpleId}|${key}`)
}

export const computePdfPositionMarkId = (
  simpleId: string,
  contentRange: FixedContentRange,
  text: string,
  imageUrl?: string,
): string => {
  const geometryKey = contentRange.geometries
    .map((item) => `${item.pageNumber}:${item.coords.join(',')}`)
    .join('|')
  return computeUniqueId(`${simpleId}|${geometryKey}|${text}|${imageUrl ?? ''}`)
}
