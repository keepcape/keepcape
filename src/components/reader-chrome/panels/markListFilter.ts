import type { IMarker } from '@/services/mark/IMarker'
import { getNotes, type Mark } from '@/services/mark/Mark'
import type { MarkStyleName } from '@/services/mark/types'
import { isSameMarkColor, normalizeMarkColor } from '@/components/reader-chrome/mark/markToolbarColors'

const FALLBACK_MARK_COLOR = '#ffff00'

export type MarkFilterKind = 'mark_pen' | 'wavy_line' | 'underline_straight' | 'bookmark' | 'favorite' | 'note'

const isDrawlineStyle = (styleName: string, kind: MarkStyleName) =>
  styleName === kind || styleName.startsWith(`${kind}-`) || styleName.startsWith(`${kind}_`)

export const hasNoteValue = (mark: Mark) =>
  getNotes(mark).some((note) => note.content.trim().length > 0)

export const resolveMarkListColor = (mark: Mark, marker?: IMarker) => {
  const raw =
    mark.customColor ||
    marker?.getDefaultColor(mark.type, mark.styleName) ||
    FALLBACK_MARK_COLOR
  return normalizeMarkColor(raw)
}

const matchesKind = (mark: Mark, kind: MarkFilterKind) => {
  if (kind === 'bookmark') {
    return mark.type === 'bookmark'
  }
  if (kind === 'favorite') {
    return mark.type === 'favorite'
  }
  if (kind === 'note') {
    return mark.type === 'drawline' && hasNoteValue(mark)
  }
  return mark.type === 'drawline' && isDrawlineStyle(mark.styleName, kind)
}

export const collectUsedDrawlineColors = (
  marks: Mark[],
  marker?: IMarker,
  kinds: MarkFilterKind[] = [],
) => {
  const drawlineKinds = kinds.filter((kind) => kind !== 'bookmark' && kind !== 'favorite')
  if (kinds.length > 0 && drawlineKinds.length === 0) {
    return []
  }
  const seen = new Set<string>()
  const colors: string[] = []
  for (const mark of marks) {
    if (mark.type !== 'drawline') {
      continue
    }
    if (drawlineKinds.length > 0 && !drawlineKinds.some((kind) => matchesKind(mark, kind))) {
      continue
    }
    const color = resolveMarkListColor(mark, marker)
    if (seen.has(color)) {
      continue
    }
    seen.add(color)
    colors.push(color)
  }
  return colors
}

export const markMatchesFilters = (
  mark: Mark,
  kinds: MarkFilterKind[],
  colors: string[],
  marker?: IMarker,
) => {
  if (mark.type === 'bookmark' || mark.type === 'favorite') {
    if (kinds.length === 0) {
      return colors.length === 0
    }
    return mark.type === 'favorite' ? kinds.includes('favorite') : kinds.includes('bookmark')
  }

  const drawlineKinds = kinds.filter((kind) => kind !== 'bookmark' && kind !== 'favorite')
  const kindOk =
    drawlineKinds.length > 0
      ? drawlineKinds.some((kind) => matchesKind(mark, kind))
      : kinds.length === 0 ||
        ((kinds.includes('bookmark') || kinds.includes('favorite')) && colors.length > 0)
  if (!kindOk) {
    return false
  }
  if (colors.length === 0) {
    return true
  }
  const color = resolveMarkListColor(mark, marker)
  return colors.some((item) => isSameMarkColor(item, color))
}
