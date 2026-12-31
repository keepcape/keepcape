/** Blob uploads do not carry the record mime type. */
export const blobContentType = 'application/octet-stream'

export const multipartOffsetMisaligned = 'Multipart upload offset is not aligned'

export const chunkRanges = (total: number, chunkSize: number) => {
  const ranges: { start: number; end: number }[] = []
  for (let start = 0; start < total; start += chunkSize) {
    ranges.push({ start, end: Math.min(start + chunkSize, total) })
  }
  return ranges
}

export const asBody = (bytes: Uint8Array) => bytes as unknown as BodyInit

/** Rejects a part that starts or ends off the vendor fragment grid. The last part may be short. */
export const assertMultipartRange = (offset: number, length: number, total: number, alignment: number) => {
  const inside = offset >= 0 && length > 0 && total >= 0 && offset + length <= total
  const alignedStart = offset % alignment === 0
  const last = offset + length === total
  const alignedLength = last || length % alignment === 0
  if (!inside || !alignedStart || !alignedLength) {
    throw new Error(multipartOffsetMisaligned)
  }
}

/** One extra attempt for a 5xx. The same chunk is sent again; the upload does not restart. */
export const sendWithServerRetry = async (send: () => Promise<Response>) => {
  const first = await send()
  if (first.status < 500) {
    return first
  }
  await first.body?.cancel()
  return send()
}

export const requireStatus = (response: Response, provider: string, allowed: number[]) => {
  if (!allowed.includes(response.status)) {
    throw new Error(`${provider} request failed: ${response.status}`)
  }
}

const streamLengthError = (size: number) => new Error(`Upload stream length does not match size ${size}`)

/** Reads one vendor chunk at a time. The whole file is never assembled. */
export async function* readUploadChunks(
  body: ReadableStream<Uint8Array>,
  size: number,
  chunkSize: number,
): AsyncGenerator<Uint8Array> {
  if (!Number.isInteger(size) || size < 0 || chunkSize <= 0) {
    throw streamLengthError(size)
  }
  const reader = body.getReader()
  let pending: Uint8Array | undefined
  const take = async (limit: number) => {
    const out = new Uint8Array(limit)
    let filled = 0
    while (filled < limit) {
      if (!pending || pending.byteLength === 0) {
        const step = await reader.read()
        if (step.done) {
          break
        }
        pending = step.value
      }
      const count = Math.min(limit - filled, pending.byteLength)
      out.set(pending.subarray(0, count), filled)
      filled += count
      pending = count === pending.byteLength ? undefined : pending.subarray(count)
    }
    if (filled === 0) {
      return undefined
    }
    return filled === limit ? out : out.subarray(0, filled)
  }
  try {
    if (size === 0) {
      const extra = await take(1)
      if (extra && extra.byteLength > 0) {
        throw streamLengthError(size)
      }
      return
    }
    let produced = 0
    while (produced < size) {
      const want = Math.min(chunkSize, size - produced)
      const chunk = await take(want)
      if (!chunk || chunk.byteLength !== want) {
        throw streamLengthError(size)
      }
      produced += chunk.byteLength
      if (produced === size) {
        const extra = await take(1)
        if (extra && extra.byteLength > 0) {
          throw streamLengthError(size)
        }
      }
      yield chunk
    }
  } finally {
    await reader.cancel().catch(() => undefined)
  }
}

/** Forwards a stream and fails unless it yields exactly `size` bytes. */
export const limitStream = (source: ReadableStream<Uint8Array>, size: number): ReadableStream<Uint8Array> => {
  const reader = source.getReader()
  let seen = 0
  return new ReadableStream({
    async pull(controller) {
      for (;;) {
        if (seen === size) {
          const extra = await reader.read()
          if (!extra.done && extra.value.byteLength > 0) {
            controller.error(streamLengthError(size))
            return
          }
          controller.close()
          return
        }
        const step = await reader.read()
        if (step.done) {
          controller.error(streamLengthError(size))
          return
        }
        if (step.value.byteLength === 0) {
          continue
        }
        if (seen + step.value.byteLength > size) {
          controller.error(streamLengthError(size))
          return
        }
        seen += step.value.byteLength
        controller.enqueue(step.value)
        if (seen === size) {
          const extra = await reader.read()
          if (!extra.done && extra.value.byteLength > 0) {
            controller.error(streamLengthError(size))
            return
          }
          controller.close()
        }
        return
      }
    },
    cancel: () => reader.cancel(),
  })
}

export const bytesStream = (bytes: Uint8Array): ReadableStream<Uint8Array> =>
  new ReadableStream({
    start(controller) {
      if (bytes.byteLength > 0) {
        controller.enqueue(bytes)
      }
      controller.close()
    },
  })

export const chainStreams = (streams: ReadableStream<Uint8Array>[]): ReadableStream<Uint8Array> => {
  let index = 0
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined
  return new ReadableStream({
    async pull(controller) {
      while (index < streams.length) {
        reader ??= streams[index].getReader()
        const step = await reader.read()
        if (step.done) {
          reader.releaseLock()
          reader = undefined
          index += 1
          continue
        }
        controller.enqueue(step.value)
        return
      }
      controller.close()
    },
    async cancel(reason) {
      await reader?.cancel(reason).catch(() => undefined)
      await Promise.all(streams.slice(index + 1).map((stream) => stream.cancel(reason).catch(() => undefined)))
    },
  })
}

/** Fetch init for a streamed body. Node requires duplex when the body is a stream. */
export const streamBody = (body: ReadableStream<Uint8Array>, init: RequestInit): RequestInit =>
  ({
    ...init,
    body: body as unknown as BodyInit,
    duplex: 'half',
  }) as RequestInit
