import {
  charOffsetsToRangeForScope,
  getTextOffsetForScope,
} from './ignoreTags'
import type { FulltextTextScope } from '@/fulltext-translate/compat/types'

export const mapTtsOffsetAcrossLayers = (
  root: Element,
  offset: number,
  from: FulltextTextScope,
  to: FulltextTextScope,
): number => {
  if (offset <= 0) {
    return 0
  }
  const range = charOffsetsToRangeForScope(root, offset, 1, from)
  if (!range) {
    return 0
  }
  return getTextOffsetForScope(root, range.startContainer, range.startOffset, to)
}

export const ttsScopeForLayer = (layer: 'original' | 'translation'): FulltextTextScope =>
  layer === 'translation' ? { includeTags: ['mt'] } : { ignoreTags: ['mt'] }
