import { EventNames, type Reader } from '@foxycape/core/kernal'
import type { DocumentCitation } from '@/ai/chat'
import { getHostContext, hasHostContext } from '@/hostContext'
import type { LookupMark } from './lookupMark'
import {
  applyLookupCitation,
  buildLookupMark,
  findLookupRecord,
  removeLookupRecord,
  upsertLookupRecord,
} from './lookupMark'
import type { LookupWordDetail } from './lookupWord'

type LookupChangeAction = 'create' | 'update' | 'delete'

const resolveStorage = async () => {
  if (!hasHostContext()) {
    return undefined
  }
  const { storage, account } = getHostContext()
  return {
    storage: storage.lookup,
    ownerId: await account.getOwnerId(),
  }
}

const emitLookupChange = (
  reader: Reader | undefined,
  action: LookupChangeAction,
  items: LookupMark[],
) => {
  reader?.events.emit(EventNames.DataChange, {
    dataType: 'lookup',
    action,
    items,
  })
}

export const findCachedLookup = async (
  markId: string,
  detail: LookupWordDetail,
): Promise<string | undefined> => {
  const host = await resolveStorage()
  const id = markId.trim()
  if (!host || !id) {
    return undefined
  }
  const mark = await host.storage.get(host.ownerId, id)
  return findLookupRecord(mark, detail)?.lookup
}

export const upsertLookupWord = async (input: {
  markId: string
  simpleId: string
  text: string
  detail: LookupWordDetail
  lookup: string
  citation?: DocumentCitation | null
  chapterTitle?: string
  reader?: Reader
}): Promise<LookupMark | undefined> => {
  const host = await resolveStorage()
  const markId = input.markId.trim()
  const simpleId = input.simpleId.trim()
  const lookup = input.lookup.trim()
  if (!host || !markId || !simpleId || !lookup) {
    return undefined
  }
  const existing = await host.storage.get(host.ownerId, markId)
  const mark = existing ?? buildLookupMark({ simpleId, text: input.text, markId })
  applyLookupCitation(mark, input.citation, input.chapterTitle)
  upsertLookupRecord(mark, {
    detail: input.detail,
    lookup,
  })
  await host.storage.put(host.ownerId, mark)
  emitLookupChange(input.reader, existing ? 'update' : 'create', [mark])
  return mark
}

export const listLookupMarks = async (simpleId: string): Promise<LookupMark[]> => {
  const host = await resolveStorage()
  const id = simpleId.trim()
  if (!host || !id) {
    return []
  }
  return host.storage.listByResource(host.ownerId, id)
}

export const deleteLookupMarks = async (
  markIds: string[],
  reader?: Reader,
): Promise<void> => {
  const host = await resolveStorage()
  if (!host || markIds.length === 0) {
    return
  }
  const removed: LookupMark[] = []
  for (const markId of markIds) {
    const id = markId.trim()
    if (!id) {
      continue
    }
    const existing = await host.storage.get(host.ownerId, id)
    await host.storage.delete(host.ownerId, id)
    if (existing) {
      removed.push(existing)
    }
  }
  if (removed.length > 0) {
    emitLookupChange(reader, 'delete', removed)
  }
}

export const deleteLookupMark = async (
  markId: string,
  reader?: Reader,
): Promise<void> => {
  await deleteLookupMarks([markId], reader)
}

export const deleteLookupRecord = async (
  markId: string,
  recordId: string,
  reader?: Reader,
): Promise<void> => {
  const host = await resolveStorage()
  const id = markId.trim()
  if (!host || !id || !recordId) {
    return
  }
  const mark = await host.storage.get(host.ownerId, id)
  if (!mark || !removeLookupRecord(mark, recordId)) {
    return
  }
  if ((mark.results ?? []).length === 0) {
    await host.storage.delete(host.ownerId, id)
    emitLookupChange(reader, 'delete', [mark])
    return
  }
  await host.storage.put(host.ownerId, mark)
  emitLookupChange(reader, 'update', [mark])
}
