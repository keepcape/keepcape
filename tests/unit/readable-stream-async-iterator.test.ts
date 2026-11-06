import { afterEach, describe, expect, it } from 'vitest'
import { ensureReadableStreamAsyncIterator } from '@/lib/ensureReadableStreamAsyncIterator'

type StreamPrototype = ReadableStream<unknown> & {
  [Symbol.asyncIterator]?: (this: ReadableStream<unknown>) => AsyncIterableIterator<unknown>
}

const prototype = ReadableStream.prototype as StreamPrototype
const nativeAsyncIterator = prototype[Symbol.asyncIterator]

const restoreAsyncIterator = () => {
  if (nativeAsyncIterator) {
    prototype[Symbol.asyncIterator] = nativeAsyncIterator
    return
  }
  delete prototype[Symbol.asyncIterator]
}

describe('ensureReadableStreamAsyncIterator', () => {
  afterEach(() => {
    restoreAsyncIterator()
  })

  it('reads enqueued chunks when the prototype has no async iterator', async () => {
    delete prototype[Symbol.asyncIterator]
    ensureReadableStreamAsyncIterator()

    const stream = new ReadableStream<string>({
      start(controller) {
        controller.enqueue('hello')
        controller.enqueue('world')
        controller.close()
      },
    })
    const values: string[] = []
    for await (const value of stream) {
      values.push(value)
    }

    expect(values).toEqual(['hello', 'world'])
  })

  it('does not replace an existing async iterator', () => {
    const existing = async function* existingIterator(this: ReadableStream<unknown>) {
      yield 'native'
    }
    prototype[Symbol.asyncIterator] = existing

    ensureReadableStreamAsyncIterator()

    expect(prototype[Symbol.asyncIterator]).toBe(existing)
  })
})
