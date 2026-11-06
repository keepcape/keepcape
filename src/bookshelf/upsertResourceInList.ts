import type { BookshelfItem } from './types'

const findItemIndex = (items: readonly BookshelfItem[], saved: BookshelfItem) => {
  if (!saved.simpleId) {
    return -1
  }
  return items.findIndex((item) => item.simpleId === saved.simpleId)
}

/** Replace one slot (or prepend). Copies the array shell, not every item. */
export const upsertResourceInList = (
  items: BookshelfItem[],
  saved: BookshelfItem,
): BookshelfItem[] => {
  const index = findItemIndex(items, saved)
  if (index < 0) {
    const next = items.slice()
    next.unshift(saved)
    return next
  }
  if (items[index] === saved) {
    return items
  }
  const next = items.slice()
  next[index] = saved
  return next
}
