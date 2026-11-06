/**
 * WebKit ships `ReadableStream#getReader` without `Symbol.asyncIterator`.
 * pdf.js `getTextContent` reads that stream with `for await`, so install a
 * `getReader` iterator before any page text is extracted. Native iterators stay put.
 */
export const ensureReadableStreamAsyncIterator = () => {
  if (typeof ReadableStream === 'undefined') {
    return
  }
  const prototype = ReadableStream.prototype as ReadableStream<unknown> & {
    [Symbol.asyncIterator]?: (this: ReadableStream<unknown>) => AsyncIterableIterator<unknown>
  }
  if (prototype[Symbol.asyncIterator]) {
    return
  }
  prototype[Symbol.asyncIterator] = async function* (this: ReadableStream<unknown>) {
    const reader = this.getReader()
    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) {
          return
        }
        yield value
      }
    } finally {
      reader.releaseLock()
    }
  }
}
