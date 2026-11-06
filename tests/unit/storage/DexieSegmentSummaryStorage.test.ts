import 'fake-indexeddb/auto'
import { afterEach, describe, expect, it } from 'vitest'
import type { Segment } from '@/ai/summary/types'
import { WebStorage } from '@/storage/WebStorage'

let dbSeq = 0

const USER_A = 'user-a'
const USER_B = 'user-b'
const GUEST = ''

const createSegment = (overrides: Partial<Segment> & { id: string } = { id: 'seg-1' }): Segment => ({
  id: 'seg-1',
  simpleId: 'book-1',
  summary: 'a short summary',
  summaryTokenCount: 4,
  inputTokenCount: 10,
  textLength: 20,
  title: 'Chapter 1',
  navPointUrl: 'ch1.xhtml',
  startFileIndex: 0,
  startOffset: 0,
  endFileIndex: 0,
  endOffset: 20,
  sequence: 0,
  isFinished: true,
  isError: false,
  errorCount: 0,
  ...overrides,
})

describe('DexieSegmentSummaryStorage', () => {
  const opened: WebStorage[] = []

  const create = () => {
    dbSeq += 1
    const instance = new WebStorage({ dbName: `segment-summary-storage-test-${dbSeq}` })
    opened.push(instance)
    return instance
  }

  afterEach(async () => {
    const instances = opened.splice(0)
    await Promise.all(instances.map(async (instance) => {
      try {
        await instance.dropDb()
      } catch {
        // ignore
      }
      try {
        await instance.dispose()
      } catch {
        // ignore
      }
    }))
  })

  it('round-trips a segment through put and get', async () => {
    const { segmentSummary } = create()
    const item = createSegment()
    await segmentSummary.put(USER_A, item)
    await expect(segmentSummary.get(USER_A, 'book-1', item.id)).resolves.toMatchObject({
      id: item.id,
      segmentId: item.id,
      ownerId: USER_A,
      simpleId: 'book-1',
      summary: item.summary,
      isFinished: true,
      isError: false,
    })
  })

  it('does not mutate the caller segment when filling ownerId and status flags', async () => {
    const { segmentSummary } = create()
    const item = createSegment({ id: 'pending-1', isFinished: undefined, isError: undefined })
    await segmentSummary.put(GUEST, item)
    expect(item.isFinished).toBeUndefined()
    expect('ownerId' in item).toBe(false)
    await expect(segmentSummary.get(GUEST, 'book-1', 'pending-1')).resolves.toMatchObject({
      id: 'pending-1',
      ownerId: '',
      isFinished: false,
      isError: false,
    })
  })

  it('keeps the same segmentId on different books when listing by owner', async () => {
    const { segmentSummary } = create()
    await segmentSummary.put(USER_A, createSegment({ id: 'shared-hash', simpleId: 'book-1', summary: 'one' }))
    await segmentSummary.put(USER_A, createSegment({ id: 'shared-hash', simpleId: 'book-2', summary: 'two' }))
    const found = await segmentSummary.listByOwner(USER_A)
    expect(found.map((item) => `${item.simpleId}:${item.segmentId}:${item.summary}`).sort()).toEqual([
      'book-1:shared-hash:one',
      'book-2:shared-hash:two',
    ])
  })

  it('lists segments of a resource in sequence order', async () => {
    const { segmentSummary } = create()
    await segmentSummary.put(USER_A, createSegment({ id: 'b', sequence: 2 }))
    await segmentSummary.put(USER_A, createSegment({ id: 'a', sequence: 0 }))
    await segmentSummary.put(USER_A, createSegment({ id: 'c', sequence: 1 }))
    await segmentSummary.put(USER_A, createSegment({ id: 'other', simpleId: 'book-2', sequence: 0 }))
    await segmentSummary.put(USER_B, createSegment({ id: 'a', sequence: 0 }))

    const found = await segmentSummary.listByResource(USER_A, 'book-1')
    expect(found.map((item) => item.segmentId)).toEqual(['a', 'c', 'b'])
  })

  it('lists segments by finished and error status indexes', async () => {
    const { segmentSummary } = create()
    await segmentSummary.put(USER_A, createSegment({ id: 'done', isFinished: true, isError: false }))
    await segmentSummary.put(USER_A, createSegment({
      id: 'pending',
      isFinished: false,
      isError: false,
      summary: '',
    }))
    await segmentSummary.put(USER_A, createSegment({
      id: 'failed',
      isFinished: false,
      isError: true,
      summary: '',
    }))
    await segmentSummary.put(USER_A, createSegment({
      id: 'other-book',
      simpleId: 'book-2',
      isFinished: false,
      isError: true,
    }))

    expect(
      (await segmentSummary.listByStatus(USER_A, 'book-1', { isFinished: true })).map((item) => item.segmentId),
    ).toEqual(['done'])
    expect(
      (await segmentSummary.listByStatus(USER_A, 'book-1', { isError: true })).map((item) => item.segmentId),
    ).toEqual(['failed'])
    expect(
      (await segmentSummary.listByStatus(USER_A, 'book-1', { isFinished: false, isError: false }))
        .map((item) => item.segmentId),
    ).toEqual(['pending'])
  })

  it('isolates the same segmentId across owners', async () => {
    const { segmentSummary } = create()
    await segmentSummary.put(USER_A, createSegment({ summary: 'from-a' }))
    await segmentSummary.put(USER_B, createSegment({ summary: 'from-b' }))
    await expect(segmentSummary.get(USER_A, 'book-1', 'seg-1')).resolves.toMatchObject({
      summary: 'from-a',
      ownerId: USER_A,
    })
    await expect(segmentSummary.get(USER_B, 'book-1', 'seg-1')).resolves.toMatchObject({
      summary: 'from-b',
      ownerId: USER_B,
    })
  })

  it('does not let one owner delete another owner segment', async () => {
    const { segmentSummary } = create()
    await segmentSummary.put(USER_A, createSegment())
    await segmentSummary.delete(USER_B, 'book-1', 'seg-1')
    await expect(segmentSummary.get(USER_A, 'book-1', 'seg-1')).resolves.toMatchObject({ id: 'seg-1' })
    await segmentSummary.delete(USER_A, 'book-1', 'seg-1')
    await expect(segmentSummary.get(USER_A, 'book-1', 'seg-1')).resolves.toBeUndefined()
  })

  it('includes empty-owner segments when querying a signed-in owner', async () => {
    const { segmentSummary } = create()
    await segmentSummary.put(GUEST, createSegment({ id: 'guest-only', summary: 'guest hello' }))
    await segmentSummary.put(GUEST, createSegment({ id: 'shared', summary: 'guest copy' }))
    await segmentSummary.put(USER_A, createSegment({ id: 'shared', summary: 'user copy' }))

    await expect(segmentSummary.get(USER_A, 'book-1', 'guest-only')).resolves.toMatchObject({
      id: 'guest-only',
      ownerId: '',
    })
    await expect(segmentSummary.get(USER_A, 'book-1', 'shared')).resolves.toMatchObject({
      summary: 'user copy',
      ownerId: USER_A,
    })
    expect((await segmentSummary.listByResource(USER_A, 'book-1')).map((item) => item.segmentId).sort())
      .toEqual(['guest-only', 'shared'])
    await expect(segmentSummary.listByResource(GUEST, 'book-1')).resolves.toHaveLength(2)
    await expect(segmentSummary.get(GUEST, 'book-1', 'shared')).resolves.toMatchObject({ summary: 'guest copy' })
  })

  it('deletes every row for one resource without touching other books', async () => {
    const { segmentSummary } = create()
    await segmentSummary.put(USER_A, createSegment({ id: 'a' }))
    await segmentSummary.put(USER_A, createSegment({ id: 'b', sequence: 1 }))
    await segmentSummary.put(USER_A, createSegment({ id: 'keep', simpleId: 'book-2' }))
    await segmentSummary.deleteByResource(USER_A, 'book-1')
    await expect(segmentSummary.listByResource(USER_A, 'book-1')).resolves.toEqual([])
    await expect(segmentSummary.get(USER_A, 'book-2', 'keep')).resolves.toMatchObject({ id: 'keep' })
  })

  it('replaces an existing segment with the same owner, resource and segmentId', async () => {
    const { segmentSummary } = create()
    await segmentSummary.put(USER_A, createSegment({ summary: 'old', isFinished: false }))
    await segmentSummary.put(USER_A, createSegment({ summary: 'new', isFinished: true }))
    await expect(segmentSummary.get(USER_A, 'book-1', 'seg-1')).resolves.toMatchObject({
      summary: 'new',
      isFinished: true,
    })
  })

  it('leaves kv and marks intact when writing segment summaries', async () => {
    const storage = create()
    await storage.kv.set('books', 'id-1', { title: 'Foxy' })
    await storage.mark.put(USER_A, {
      markId: 'mark-1',
      simpleId: 'book-1',
      type: 'drawline',
      text: 'hello',
      styleName: 'mark_pen',
      contentRange: {
        kind: 'reflowable',
        start: { tagName: 'p', tagIndex: 0, textOffset: 0 },
        end: { tagName: 'p', tagIndex: 0, textOffset: 4 },
      },
      url: 'ch.xhtml',
      createdAt: Date.parse('2026-01-01T00:00:00.000Z'),
      updatedAt: Date.parse('2026-01-01T00:00:00.000Z'),
    })
    await storage.segmentSummary.put(USER_A, createSegment())
    await expect(storage.kv.get('books', 'id-1')).resolves.toEqual({ title: 'Foxy' })
    await expect(storage.mark.get(USER_A, 'mark-1')).resolves.toMatchObject({ markId: 'mark-1' })
    await expect(storage.segmentSummary.get(USER_A, 'book-1', 'seg-1')).resolves.toMatchObject({ id: 'seg-1' })
  })

  it('clears segment summaries together with kv when dropDb is called', async () => {
    const storage = create()
    await storage.segmentSummary.put(USER_A, createSegment())
    await storage.dropDb()
    await expect(storage.segmentSummary.get(USER_A, 'book-1', 'seg-1')).resolves.toBeUndefined()
    await storage.segmentSummary.put(USER_A, createSegment({ summary: 'after-drop' }))
    await expect(storage.segmentSummary.get(USER_A, 'book-1', 'seg-1')).resolves.toMatchObject({
      summary: 'after-drop',
    })
  })

  it('returns empty results after dispose', async () => {
    const storage = create()
    await storage.segmentSummary.put(USER_A, createSegment())
    await storage.dispose()
    await expect(storage.segmentSummary.get(USER_A, 'book-1', 'seg-1')).resolves.toBeUndefined()
    await storage.segmentSummary.put(USER_A, createSegment({ id: 'seg-2' }))
    await expect(storage.segmentSummary.get(USER_A, 'book-1', 'seg-2')).resolves.toBeUndefined()
    await expect(storage.segmentSummary.listByResource(USER_A, 'book-1')).resolves.toEqual([])
    await expect(storage.segmentSummary.listByStatus(USER_A, 'book-1', { isFinished: true })).resolves.toEqual([])
    await storage.segmentSummary.delete(USER_A, 'book-1', 'seg-1')
    await storage.segmentSummary.deleteByResource(USER_A, 'book-1')
  })
})
