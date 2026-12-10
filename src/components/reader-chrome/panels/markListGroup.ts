import type { Mark } from '@/services/mark/Mark'

export type MarkSortMode = 'progress' | 'updateDesc' | 'updateAsc'

export type MarkListGroup = {
  key: string
  title: string
  items: Mark[]
}

type NavGroupSource = {
  navUrl?: string
  navTitle?: string
}

export const hasNavInfo = (item: NavGroupSource) =>
  Boolean(item.navUrl?.trim() || item.navTitle?.trim())

export const navGroupKey = (item: NavGroupSource) =>
  item.navUrl?.trim() || item.navTitle?.trim() || ''

export const navGroupTitle = (items: NavGroupSource[], ungroupedTitle: string) => {
  const titled = items.find((item) => item.navTitle?.trim())
  if (titled?.navTitle?.trim()) {
    return titled.navTitle.trim()
  }
  const linked = items.find((item) => item.navUrl?.trim())
  if (linked?.navUrl?.trim()) {
    return linked.navUrl.trim()
  }
  return ungroupedTitle
}

export const hasMarkNavInfo = (mark: Mark) => hasNavInfo(mark)

const getNavKey = (mark: Mark) => navGroupKey(mark)

const resolveGroupTitle = (items: Mark[], ungroupedTitle: string) =>
  navGroupTitle(items, ungroupedTitle)

const getProgress = (mark: Mark) =>
  typeof mark.progress === 'number' ? mark.progress : Number.POSITIVE_INFINITY

const getPageNumber = (mark: Mark) =>
  typeof mark.pageNumber === 'number' ? mark.pageNumber : Number.POSITIVE_INFINITY

const compareByProgress = (a: Mark, b: Mark) => {
  const progress = getProgress(a) - getProgress(b)
  if (progress !== 0) {
    return progress
  }
  return getPageNumber(a) - getPageNumber(b)
}

const compareByUpdateTime = (a: Mark, b: Mark, direction: 1 | -1) => {
  const av = a.updatedAt ?? 0
  const bv = b.updatedAt ?? 0
  if (av !== bv) {
    return (av - bv) * direction
  }
  return compareByProgress(a, b)
}

const sortMarksInGroup = (items: Mark[], mode: MarkSortMode) =>
  [...items].sort((a, b) => {
    if (mode === 'progress') {
      return compareByProgress(a, b)
    }
    if (mode === 'updateDesc') {
      return compareByUpdateTime(a, b, -1)
    }
    return compareByUpdateTime(a, b, 1)
  })

const getGroupOrder = (items: Mark[]) => {
  let minProgress = Number.POSITIVE_INFINITY
  let minPage = Number.POSITIVE_INFINITY
  for (const item of items) {
    minProgress = Math.min(minProgress, getProgress(item))
    minPage = Math.min(minPage, getPageNumber(item))
  }
  return { minProgress, minPage }
}

export const groupAndSortMarks = (
  marks: Mark[],
  mode: MarkSortMode,
  ungroupedTitle: string,
): MarkListGroup[] => {
  if (marks.length === 0) {
    return []
  }
  if (!marks.some(hasMarkNavInfo)) {
    return [
      {
        key: '',
        title: '',
        items: sortMarksInGroup(marks, mode),
      },
    ]
  }
  const grouped = new Map<string, Mark[]>()
  for (const mark of marks) {
    const key = getNavKey(mark)
    const list = grouped.get(key)
    if (list) {
      list.push(mark)
    } else {
      grouped.set(key, [mark])
    }
  }
  const groups: MarkListGroup[] = []
  let ungrouped: MarkListGroup | undefined
  for (const [key, items] of grouped) {
    const group: MarkListGroup = {
      key,
      title: key ? resolveGroupTitle(items, ungroupedTitle) : ungroupedTitle,
      items: sortMarksInGroup(items, mode),
    }
    if (!key) {
      ungrouped = group
      continue
    }
    groups.push(group)
  }
  groups.sort((a, b) => {
    const ao = getGroupOrder(a.items)
    const bo = getGroupOrder(b.items)
    if (ao.minProgress !== bo.minProgress) {
      return ao.minProgress - bo.minProgress
    }
    return ao.minPage - bo.minPage
  })
  if (ungrouped) {
    groups.push(ungrouped)
  }
  return groups
}

export type MarkListHeaderRow = {
  id: string
  type: 'header'
  title: string
  groupKey: string
}

export type MarkListMarkRow = {
  id: string
  type: 'mark'
  title: string
  groupKey: string
  mark: Mark
  hideDivider: boolean
}

export type MarkListRow = MarkListHeaderRow | MarkListMarkRow

export const flattenMarkGroups = (groups: MarkListGroup[]): MarkListRow[] => {
  const rows: MarkListRow[] = []
  for (const group of groups) {
    const groupKey = group.key || '__ungrouped__'
    if (group.title) {
      rows.push({
        id: `header:${groupKey}`,
        type: 'header',
        title: group.title,
        groupKey,
      })
    }
    const lastIndex = group.items.length - 1
    for (let i = 0; i < group.items.length; i++) {
      const mark = group.items[i]
      rows.push({
        id: mark.markId,
        type: 'mark',
        title: group.title,
        groupKey,
        mark,
        hideDivider: i === lastIndex,
      })
    }
  }
  return rows
}
