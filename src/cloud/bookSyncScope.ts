export type BookSyncScope = 'all' | 'selected'

export const asBookSyncScope = (value: unknown): BookSyncScope =>
  value === 'selected' ? 'selected' : 'all'

export const isBookInSyncSet = (
  allowSync: boolean | undefined,
  scope: BookSyncScope,
) => {
  if (allowSync === false) {
    return false
  }
  if (scope === 'selected') {
    return allowSync === true
  }
  return true
}
