import { EventNames, type Reader } from '@foxycape/core/kernal'
import type { DocumentCitation } from '@/ai/chat'
import type { IOwner } from '@/identity/IOwner'
import type { IStorage } from '@/storage/IStorage'
import type { ExplainMark } from './explainMark'
import {
  applyExplainCitation,
  buildExplainMark,
  findExplainRecord,
  removeExplainRecord,
  upsertExplainRecord,
} from './explainMark'
type ExplainChangeAction = 'create' | 'update' | 'delete'

export type ExplainStorePorts = {
  storage: Pick<IStorage, 'explain'>
  owner: IOwner
}

const resolveStorage = async (ports?: ExplainStorePorts) => {
  if (!ports) {
    return undefined
  }
  return {
    storage: ports.storage.explain,
    ownerId: await ports.owner.getOwnerId(),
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
  ports: ExplainStorePorts | undefined,
  markId: string,
): Promise<string | undefined> => {
  const host = await resolveStorage(ports)
  const id = markId.trim()
  if (!host || !id) {
    return undefined
  }
  const mark = await host.storage.get(host.ownerId, id)
  return findExplainRecord(mark)?.explanation
}

export const upsertExplainPassage = async (
  ports: ExplainStorePorts | undefined,
  input: {
  markId: string
  simpleId: string
  text: string
  explanation: string
  citation?: DocumentCitation | null
  chapterTitle?: string
  reader?: Reader
}): Promise<ExplainMark | undefined> => {
  const host = await resolveStorage(ports)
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
    detail: 'brief',
    explanation,
  })
  await host.storage.put(host.ownerId, mark)
  emitExplainChange(input.reader, existing ? 'update' : 'create', [mark])
  return mark
}

export const listExplainMarks = async (
  ports: ExplainStorePorts | undefined,
  simpleId: string,
): Promise<ExplainMark[]> => {
  const host = await resolveStorage(ports)
  const id = simpleId.trim()
  if (!host || !id) {
    return []
  }
  return host.storage.listByResource(host.ownerId, id)
}

export const deleteExplainMarks = async (
  ports: ExplainStorePorts | undefined,
  markIds: string[],
  reader?: Reader,
): Promise<void> => {
  const host = await resolveStorage(ports)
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
  ports: ExplainStorePorts | undefined,
  markId: string,
  reader?: Reader,
): Promise<void> => {
  await deleteExplainMarks(ports, [markId], reader)
}

export const deleteExplainRecord = async (
  ports: ExplainStorePorts | undefined,
  markId: string,
  recordId: string,
  reader?: Reader,
): Promise<void> => {
  const host = await resolveStorage(ports)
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
