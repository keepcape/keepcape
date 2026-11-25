import { beforeEach, describe, expect, it, vi } from 'vitest'
import { HarmonyHttpClient } from '../../src-harmony/src/HarmonyHttpClient'

const { callHarmony } = vi.hoisted(() => ({
  callHarmony: vi.fn(),
}))

vi.mock('../../src-harmony/src/HarmonyBridge', () => ({
  callHarmony: (...args: unknown[]) => callHarmony(...args),
}))

type HttpCall = {
  url?: string
  httpMethod?: string
  headers?: string
  data?: string
  path?: string
  rangeStart?: number
  responseType?: string
}

const calls = () => callHarmony.mock.calls.map((call) => ({ method: call[0] as string, args: call[1] as HttpCall }))

const headersOf = (call: { args: HttpCall }) => JSON.parse(call.args.headers ?? '{}') as Record<string, string>

describe('HarmonyHttpClient', () => {
  beforeEach(() => {
    callHarmony.mockReset()
  })

  it('follows a redirect and drops Authorization when the host changes', async () => {
    callHarmony.mockImplementation(async (_method: string, args?: HttpCall) => {
      if (args?.url?.includes('graph.example')) {
        return {
          status: 302,
          headers: JSON.stringify({ Location: 'https://cdn.example/file' }),
          body: '',
          binary: false,
          storedBytes: 0,
        }
      }
      return { status: 200, headers: '{}', body: 'hello', binary: false, storedBytes: 0 }
    })
    const client = new HarmonyHttpClient()

    await expect(
      client.get('https://graph.example/item', {
        requireCORSProxy: true,
        responseType: 'text',
        headers: { Authorization: 'Bearer token', 'User-Agent': 'pan.baidu.com' },
      }),
    ).resolves.toBe('hello')

    const hops = calls().filter((call) => call.method === 'httpRequest')
    expect(hops).toHaveLength(2)
    expect(headersOf(hops[0])).toMatchObject({
      Authorization: 'Bearer token',
      'User-Agent': 'pan.baidu.com',
    })
    expect(headersOf(hops[1])['User-Agent']).toBe('pan.baidu.com')
    expect(headersOf(hops[1]).Authorization).toBeUndefined()
    expect(hops[1].args.url).toBe('https://cdn.example/file')
  })

  it('returns a stored range without copying the bytes back', async () => {
    callHarmony.mockResolvedValue({
      status: 206,
      headers: JSON.stringify({ 'Content-Range': 'bytes 0-3/10' }),
      body: '',
      binary: true,
      storedBytes: 4,
    })
    const client = new HarmonyHttpClient()

    await expect(
      client.getRange(
        'https://pan.baidu.com/file',
        { start: 0, end: 4 },
        {
          requireCORSProxy: true,
          appendPath: '/data/files/cache/resource/book.epub.part',
          headers: { 'User-Agent': 'pan.baidu.com' },
        },
      ),
    ).resolves.toEqual({
      data: new Uint8Array(0),
      status: 206,
      partial: true,
      totalSize: 10,
      storedBytes: 4,
    })

    const request = calls().find((call) => call.method === 'httpRequest')
    expect(request?.args.path).toBe('/data/files/cache/resource/book.epub.part')
    expect(request?.args.rangeStart).toBe(0)
    expect(headersOf(request!).Range).toBe('bytes=0-3')
  })

  it('returns a small body so a Baidu error can be recognized', async () => {
    const payload = '{"errno":31326,"show_msg":"anti hotlinking"}'
    callHarmony.mockResolvedValue({
      status: 200,
      headers: '{}',
      body: btoa(payload),
      binary: true,
      storedBytes: 0,
    })
    const client = new HarmonyHttpClient()

    const result = await client.getRange('https://pan.baidu.com/file', { start: 0, end: 48 }, {
      requireCORSProxy: true,
    })
    expect(new TextDecoder().decode(result.data)).toBe(payload)
    expect(result.storedBytes).toBeUndefined()
    expect(result.partial).toBe(false)
  })

  it('reports an unauthorized response', async () => {
    callHarmony.mockResolvedValue({
      status: 401,
      headers: '{}',
      body: '',
      binary: false,
      storedBytes: 0,
    })
    const client = new HarmonyHttpClient()

    await expect(client.get('https://graph.example/item', { requireCORSProxy: true })).rejects.toThrow(
      /status:\s*401/,
    )
  })

  it('posts raw JSON through the native client', async () => {
    callHarmony.mockResolvedValue({
      status: 200,
      headers: '{}',
      body: '{"ok":true}',
      binary: false,
      storedBytes: 0,
    })
    const client = new HarmonyHttpClient()

    await expect(
      client.post('https://api.dropboxapi.com/2/files/list_folder', { path: '' }, {
        requireCORSProxy: true,
        requestBodyType: 'raw',
        responseType: 'json',
        headers: { Authorization: 'Bearer token' },
      }),
    ).resolves.toEqual({ ok: true })

    const request = calls().find((call) => call.method === 'httpRequest')
    expect(request?.args.httpMethod).toBe('POST')
    expect(request?.args.data).toBe('{"path":""}')
    expect(headersOf(request!)['Content-Type']).toBe('application/json')
    expect(headersOf(request!).Authorization).toBe('Bearer token')
  })
})
