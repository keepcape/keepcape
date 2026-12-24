import type { Reader } from '@foxycape/core/kernal'
import { lookupBookshelfResource, type BookshelfResourceLookup } from '@/reader/lookupBookshelfResource'
import type { ResourceTabPayload } from '@/reader-api/resourceTabPayload'

const asId = (value: unknown): string | undefined => {
  if (typeof value !== 'string') {
    return undefined
  }
  const trimmed = value.trim()
  return trimmed || undefined
}

export const readerBookIds = (reader: Reader | null | undefined) => {
  const id = asId(reader?.context?.id)
  return id ? [id] : []
}

export const tabBookIds = (tab: { payload?: ResourceTabPayload } | undefined) => {
  const id = tab?.payload?.simpleId?.trim()
  return id ? [id] : []
}

export const readerMatchesBookId = (reader: Reader | null | undefined, simpleId: string) => {
  const id = simpleId.trim()
  return !!id && readerBookIds(reader).includes(id)
}

/** Title from the resources table only. Empty when the book has no bookshelf row. */
export const resolveShelfBookTitle = async (
  id: string,
  lookup?: BookshelfResourceLookup,
): Promise<string | undefined> => {
  const seed = id.trim()
  if (!seed) {
    return undefined
  }
  const stored = await lookupBookshelfResource({ simpleId: seed }, lookup)
  const title = stored?.title?.trim() || stored?.fileName?.trim()
  return title || undefined
}
