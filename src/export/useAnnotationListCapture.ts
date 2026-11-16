import { nextTick, ref, type Ref } from 'vue'
import { captureShareCard } from '@/services/share/card/exportShareCard'
import type { MarkListRow } from '@/components/reader-chrome/panels/markListGroup'

type CaptureHost = {
  element?: unknown
}

const hostElement = (host: CaptureHost | null) => {
  const element = host?.element
  if (element instanceof HTMLElement) {
    return element
  }
  if (element && typeof element === 'object' && 'value' in element && element.value instanceof HTMLElement) {
    return element.value
  }
  return null
}

const opaqueBackground = (start: HTMLElement | null) => {
  let node = start
  while (node) {
    const color = getComputedStyle(node).backgroundColor
    if (color && color !== 'transparent' && !/^rgba\(\s*0\s*,\s*0\s*,\s*0\s*,\s*0\s*\)$/.test(color)) {
      return color
    }
    node = node.parentElement
  }
  return 'Canvas'
}

export const useAnnotationListCapture = (
  listRoot: Ref<HTMLElement | null>,
  getHost: () => CaptureHost | null,
) => {
  const capturing = ref(false)
  const width = ref(0)
  const background = ref('Canvas')

  const capture = async () => {
    const list = listRoot.value
    width.value = list?.clientWidth || 320
    background.value = opaqueBackground(list)
    capturing.value = true
    try {
      await nextTick()
      const node = hostElement(getHost())
      if (!(node instanceof HTMLElement)) {
        throw new Error('Could not share this card')
      }
      return await captureShareCard(node, 2)
    } finally {
      capturing.value = false
    }
  }

  return {
    capturing,
    width,
    background,
    capture,
  }
}

export const selectedMarkCaptureRows = (rows: MarkListRow[], selectedIds: string[]) => {
  const selected = new Set(selectedIds)
  const kept: MarkListRow[] = []
  let header: Extract<MarkListRow, { type: 'header' }> | null = null
  let headerUsed = false
  for (const row of rows) {
    if (row.type === 'header') {
      header = row
      headerUsed = false
      continue
    }
    if (!selected.has(row.mark.markId)) {
      continue
    }
    if (header && !headerUsed) {
      kept.push(header)
      headerUsed = true
    }
    kept.push({ ...row, hideDivider: false })
  }
  return kept.map((row, index) => {
    if (row.type !== 'mark') {
      return row
    }
    const next = kept[index + 1]
    return { ...row, hideDivider: !next || next.type === 'header' }
  })
}

export const selectedCaptureGroups = <T extends { markId: string }>(
  groups: readonly { key: string; title: string; items: T[] }[],
  selectedIds: string[],
) => {
  const selected = new Set(selectedIds)
  return groups.flatMap((group) => {
    const items = group.items.filter((item) => selected.has(item.markId))
    return items.length > 0 ? [{ ...group, items }] : []
  })
}
