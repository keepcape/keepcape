import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpClient } from '@foxycape/core/kernal/network/HttpClient'
import { authorizeBearer } from '@/data-sync/sync-source/authorize-http'
import { createOfficialFileStorage } from '@/data-sync/sync-source/create-official-file-storage'
import type { OfficialStorageCallbacks } from '@/data-sync/sync-source/storage/official/client'

const apiBaseUrl = 'https://api.example.test'
const ossHost = 'https://oss.example.test'

const encoder = new TextEncoder()
const decoder = new TextDecoder()

const streamOf = (bytes: Uint8Array) =>
  new ReadableStream<Uint8Array>({
    start: (controller) => {
      if (bytes.byteLength > 0) {
        controller.enqueue(bytes)
      }
      controller.close()
    },
  })

const bytesFromStream = async (body: ReadableStream<Uint8Array>) => {
  const reader = body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    if (value) {
      chunks.push(value)
      length += value.byteLength
    }
  }
  const out = new Uint8Array(length)
  let offset = 0
  for (const chunk of chunks) {
    out.set(chunk, offset)
    offset += chunk.byteLength
  }
  return out
}

const readBody = async (body: BodyInit | null | undefined) => {
  if (!body) {
    return new Uint8Array()
  }
  if (typeof body === 'string') {
    return encoder.encode(body)
  }
  if (body instanceof Uint8Array) {
    return body
  }
  if (body instanceof ArrayBuffer) {
    return new Uint8Array(body)
  }
  if (body instanceof Blob) {
    return new Uint8Array(await body.arrayBuffer())
  }
  return bytesFromStream(body as ReadableStream<Uint8Array>)
}

const jsonResponse = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const createFiles = (callbacks: OfficialStorageCallbacks = {}) =>
  createOfficialFileStorage(
    { apiBaseUrl, ...callbacks },
    new HttpClient(),
    authorizeBearer(async () => 'official-token'),
  )

describe('OfficialFileStorage', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('uploads, downloads, and deletes a path without authorizing signed URLs', async () => {
    const objects = new Map<string, Uint8Array>()
    const signedAuth: string[] = []

    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
      const method = (init?.method ?? 'GET').toUpperCase()
      const auth = new Headers(init?.headers).get('Authorization') ?? ''

      if (url.startsWith(`${apiBaseUrl}/reader/oss/objects/`)) {
        expect(auth).toBe('Bearer official-token')
        const payload = JSON.parse(decoder.decode(await readBody(init?.body))) as { path?: string; size?: number }
        const path = payload.path ?? ''
        if (url.endsWith('/stat')) {
          return objects.has(path) ? jsonResponse(200, { success: true }) : jsonResponse(404, { success: false })
        }
        if (url.endsWith('/geturl')) {
          if (!objects.has(path)) {
            return jsonResponse(404, { success: false })
          }
          return jsonResponse(200, { url: `${ossHost}/get/${encodeURIComponent(path)}` })
        }
        if (url.endsWith('/puturl')) {
          return jsonResponse(200, { url: `${ossHost}/put/${encodeURIComponent(path)}` })
        }
        if (url.endsWith('/delete')) {
          objects.delete(path)
          return jsonResponse(200, { success: true })
        }
      }

      signedAuth.push(auth)
      if (url.startsWith(`${ossHost}/put/`) && method === 'PUT') {
        const path = decodeURIComponent(url.slice(`${ossHost}/put/`.length))
        objects.set(path, await readBody(init?.body))
        return new Response(null, { status: 200 })
      }
      if (url.startsWith(`${ossHost}/get/`) && method === 'GET') {
        const path = decodeURIComponent(url.slice(`${ossHost}/get/`.length))
        const bytes = objects.get(path)
        if (!bytes) {
          return new Response(null, { status: 404 })
        }
        return new Response(bytes, { status: 200 })
      }
      return new Response('missing', { status: 500 })
    })

    const files = createOfficialFileStorage(
      { apiBaseUrl },
      new HttpClient(),
      authorizeBearer(async () => 'official-token'),
    )

    expect(await files.hasFile('metadata/marks/m1.json')).toBe(false)
    expect(await files.downloadFile('metadata/marks/m1.json')).toBeUndefined()

    const payload = encoder.encode('{"ok":true}')
    await files.uploadFile('metadata/marks/m1.json', streamOf(payload), payload.byteLength)
    expect(await files.hasFile('metadata/marks/m1.json')).toBe(true)

    const downloaded = await files.downloadFile('metadata/marks/m1.json')
    expect(downloaded).toBeDefined()
    expect(decoder.decode(await bytesFromStream(downloaded!))).toBe('{"ok":true}')

    await files.deleteFile('metadata/marks/m1.json')
    expect(await files.hasFile('metadata/marks/m1.json')).toBe(false)
    await files.deleteFile('metadata/marks/m1.json')

    expect(signedAuth.length).toBeGreaterThan(0)
    expect(signedAuth.every((value) => value === '')).toBe(true)
  })

  it('treats an HTTP 200 failure body as an error', async () => {
    vi.stubGlobal('fetch', async () =>
      jsonResponse(200, { Success: false, Code: 50, Description: 'denied' }),
    )
    const files = createFiles()
    await expect(files.hasFile('files/ab/abc')).rejects.toThrow('50 denied')
    await expect(files.deleteFile('files/ab/abc')).rejects.toThrow('50 denied')
    await expect(files.downloadFile('files/ab/abc')).rejects.toThrow('50 denied')
    await expect(files.uploadFile('files/ab/abc', streamOf(encoder.encode('a')), 1)).rejects.toThrow(
      '50 denied',
    )
  })

  it('refreshes the token once after an HTTP 200 auth failure', async () => {
    const refreshes: boolean[] = []
    vi.stubGlobal('fetch', async (_input: RequestInfo | URL, init?: RequestInit) =>
      new Headers(init?.headers).get('Authorization') === 'Bearer fresh'
        ? jsonResponse(200, { success: true })
        : jsonResponse(200, { Success: false, Code: 18 }),
    )
    const files = createOfficialFileStorage(
      { apiBaseUrl },
      new HttpClient(),
      authorizeBearer(async (forceRefresh) => {
        refreshes.push(forceRefresh)
        return forceRefresh ? 'fresh' : 'stale'
      }),
    )
    expect(await files.hasFile('files/ab/abc')).toBe(true)
    expect(refreshes).toEqual([false, true])

    await expect(createFiles().hasFile('files/ab/abc')).rejects.toThrow('18')
  })

  it('reports full storage', async () => {
    vi.stubGlobal('fetch', async () => jsonResponse(200, { success: false, code: 301 }))
    const onStorageFull = vi.fn()
    const files = createFiles({ onStorageFull })
    await expect(files.uploadFile('files/ab/abc', streamOf(encoder.encode('a')), 1)).rejects.toThrow(
      '301',
    )
    expect(onStorageFull).toHaveBeenCalledTimes(1)
  })

  it('uploads a fixed-length body and reports usage for book files and covers', async () => {
    const uploads: RequestInit[] = []
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).startsWith(ossHost)) {
        uploads.push(init ?? {})
        return new Response(null, { status: 200 })
      }
      if (String(input).endsWith('/delete')) {
        return jsonResponse(200, { success: true, data: true, currentFileLength: 0 })
      }
      const url = `${ossHost}/put`
      return jsonResponse(200, { success: true, url, data: { url, currentFileLength: 4 } })
    })
    const onUsageChange = vi.fn()
    const files = createFiles({ onUsageChange })
    await files.uploadFile('metadata/marks/m1.json', streamOf(encoder.encode('a')), 1)
    await files.deleteFile('metadata/marks/m1.json')
    expect(onUsageChange).not.toHaveBeenCalled()
    await files.uploadFile('files/ab/abc', streamOf(encoder.encode('abc')), 3)
    await files.deleteFile('covers/ab/abc')
    expect(onUsageChange.mock.calls).toEqual([[4], [0]])
    expect(uploads[1].body).toBeInstanceOf(Blob)
    expect((uploads[1].body as Blob).size).toBe(3)
    expect(uploads[1].signal).toBeInstanceOf(AbortSignal)
  })

  it('reports reserved usage even when the upload fails', async () => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) =>
      String(input).startsWith(ossHost)
        ? new Response(null, { status: 500 })
        : jsonResponse(200, { success: true, data: { url: `${ossHost}/put`, currentFileLength: 3 } }),
    )
    const onUsageChange = vi.fn()
    const files = createFiles({ onUsageChange })
    await expect(files.uploadFile('files/ab/abc', streamOf(encoder.encode('abc')), 3)).rejects.toThrow('500')
    expect(onUsageChange).toHaveBeenCalledWith(3)
  })

  it('skips the usage report when the response has none', async () => {
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) =>
      String(input).startsWith(ossHost)
        ? new Response(null, { status: 200 })
        : jsonResponse(200, { success: true, url: `${ossHost}/put` }),
    )
    const onUsageChange = vi.fn()
    const files = createFiles({ onUsageChange })
    await files.uploadFile('files/ab/abc', streamOf(encoder.encode('abc')), 3)
    await files.deleteFile('files/ab/abc')
    expect(onUsageChange).not.toHaveBeenCalled()
  })

  it('aborts an API request that does not answer', async () => {
    vi.useFakeTimers()
    try {
      vi.stubGlobal(
        'fetch',
        (_input: RequestInfo | URL, init?: RequestInit) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () => reject(new Error('aborted')))
          }),
      )
      const pending = expect(createFiles().hasFile('files/ab/abc')).rejects.toThrow('aborted')
      await vi.advanceTimersByTimeAsync(60_000)
      await pending
    } finally {
      vi.useRealTimers()
    }
  })
})
