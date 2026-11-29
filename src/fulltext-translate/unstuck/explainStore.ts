import { EventNames, type Reader } from '@foxycape/core/kernal'
import type { DocumentCitation } from '@/ai/chat'
import { getHostContext, hasHostContext } from '@/hostContext'
import type { ExplainMark } from './explainMark'
import {
  applyExplainCitation,
  buildExplainMark,
  findExplainRecord,
  removeExplainRecord,
  upsertExplainRecord,
} from './explainMark'
import type { ExplainPassageDetail } from './explainPassage'

type ExplainChangeAction = 'create' | 'update' | 'delete'

const resolveStorage = async () => {
  if (!hasHostContext()) {
    return undefined
  }
  const { storage, account } = getHostContext()
  return {
    storage: storage.explain,
    ownerId: await account.getOwnerId(),
  }
}

const emitExplainChange = (
  reader: Reader | undefined,
  action: ExplainChangeAction,
  items: ExplainMark[],
) => {
  reader?.events.emit(EventNames.DataChange, {
    dataType: 'explain',
    action,
    items,
  })
}

export const findCachedExplanation = async (
  markId: string,
  detail: ExplainPassageDetail,
): Promise<string | undefined> => {
  const host = await resolveStorage()
  const id = markId.trim()
  if (!host || !id) {
    return undefined
  }
  const mark = await host.storage.get(host.ownerId, id)
  return findExplainRecord(mark, detail)?.explanation
}

export const upsertExplainPassage = async (input: {
  markId: string
  simpleId: string
  text: string
  detail: ExplainPassageDetail
  explanation: string
  citation?: DocumentCitation | null
  chapterTitle?: string
  reader?: Reader
}): Promise<ExplainMark | undefined> => {
  const host = await resolveStorage()
  const markId = input.markId.trim()
  const simpleId = input.simpleId.trim()
  const explanation = input.explanation.trim()
  if (!host || !markId || !simpleId || !explanation) {
    return undefined
  }
  const existing = await host.storage.get(host.ownerId, markId)
  const mark = existing ?? buildExplainMark({ simpleId, text: input.text, markId })
  applyExplainCitation(mark, input.citation, input.chapterTitle)
  upsertExplainRecord(mark, {
    detail: input.detail,
    explanation,
  })
  await host.storage.put(host.ownerId, mark)
  emitExplainChange(input.reader, existing ? 'update' : 'create', [mark])
  return mark
}

export const listExplainMarks = async (simpleId: string): Promise<ExplainMark[]> => {
  const host = await resolveStorage()
  const id = simpleId.trim()
  if (!host || !id) {
    return []
  }
  return host.storage.listByResource(host.ownerId, id)
}

export const deleteExplainMarks = async (
  markIds: string[],
  reader?: Reader,
): Promise<void> => {
  const host = await resolveStorage()
  if (!host || markIds.length === 0) {
    return
  }
  const removed: ExplainMark[] = []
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
    emitExplainChange(reader, 'delete', removed)
  }
}

export const deleteExplainMark = async (
  markId: string,
  reader?: Reader,
): Promise<void> => {
  await deleteExplainMarks([markId], reader)
}

export const deleteExplainRecord = async (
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
  if (!mark || !removeExplainRecord(mark, recordId)) {
    return
  }
  if ((mark.results ?? []).length === 0) {
    await host.storage.delete(host.ownerId, id)
    emitExplainChange(reader, 'delete', [mark])
    return
  }
  await host.storage.put(host.ownerId, mark)
  emitExplainChange(reader, 'update', [mark])
}
