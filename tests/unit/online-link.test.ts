import { afterEach, describe, expect, it, vi } from 'vitest'

const fetchEventSource = vi.fn()

vi.mock('@microsoft/fetch-event-source', () => ({
  fetchEventSource: (...args: unknown[]) => fetchEventSource(...args),
}))

import { OnlineLink } from '@/online/OnlineLink'
import { onlineSyncType } from '@/online/onlineChannel'

type OpenHandler = (response: Response) => Promise<void>
type MessageHandler = (event: { event: string; data: string }) => void

describe('OnlineLink', () => {
  afterEach(() => {
    fetchEventSource.mockReset()
  })

  it('dispatches a sync envelope and signs a new url after reconnect', async () => {
    const urls: string[] = []
    const onSync = vi.fn()
    fetchEventSource.mockImplementation(
      async (
        url: string,
        options: { signal: AbortSignal; onopen: OpenHandler; onmessage: MessageHandler },
      ) => {
        urls.push(url)
        await options.onopen(
          new Response(null, { status: 200, headers: { 'content-type': 'text/event-stream' } }),
        )
        options.onmessage({ event: '', data: '{"type":"sync","data":{"cursor":1}}' })
        options.onmessage({ event: '', data: '{"type":"other","data":{"cursor":2}}' })
        options.onmessage({ event: '', data: 'not-json' })
        await new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new Error('aborted')))
        })
      },
    )
    let nonce = 0
    const link = new OnlineLink({
      signedGetUrl: async () => `https://api.example/listen?n=${++nonce}`,
      isOnline: () => true,
    })
    link.on(onlineSyncType, onSync)
    link.start()
    await vi.waitFor(() => expect(onSync).toHaveBeenCalledTimes(1))
    expect(onSync).toHaveBeenCalledWith({ cursor: 1 })
    expect(urls).toEqual(['https://api.example/listen?n=1'])

    link.reconnect()
    await vi.waitFor(() => expect(urls).toHaveLength(2))
    expect(urls[1]).toBe('https://api.example/listen?n=2')
    link.stop()
  })

  it('does not sign another url while paused', async () => {
    fetchEventSource.mockImplementation(
      (_url: string, options: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => {
          options.signal.addEventListener('abort', () => reject(new Error('aborted')))
        }),
    )
    const signedGetUrl = vi.fn(async () => 'https://api.example/listen')
    const link = new OnlineLink({
      signedGetUrl,
      isOnline: () => true,
    })
    link.start()
    await vi.waitFor(() => expect(signedGetUrl).toHaveBeenCalledTimes(1))
    link.pause()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(signedGetUrl).toHaveBeenCalledTimes(1)
    link.stop()
  })
})
