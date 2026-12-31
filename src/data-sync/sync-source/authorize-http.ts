import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { baiduUserAgent } from './storage/baidu/client'

export type AuthorizedHttpRequest = {
  input: RequestInfo | URL
  init?: RequestInit
}

export type AuthorizeHttpContext = {
  forceRefresh: boolean
}

/** Rewrites a request before it is sent. Token reads and UI login stay in the caller. */
export type AuthorizeHttpRequest = (
  request: AuthorizedHttpRequest,
  context: AuthorizeHttpContext,
) => AuthorizedHttpRequest | Promise<AuthorizedHttpRequest>

export type ReadAccessToken = (forceRefresh: boolean) => Promise<string>

const requestUrl = (input: RequestInfo | URL) => {
  if (typeof input === 'string') {
    return input
  }
  if (input instanceof URL) {
    return input.href
  }
  return input.url
}

const withHeader = (init: RequestInit | undefined, name: string, value: string): RequestInit => {
  const headers = new Headers(init?.headers)
  headers.set(name, value)
  return { ...init, headers }
}

const requireToken = async (readToken: ReadAccessToken, forceRefresh: boolean) => {
  const token = await readToken(forceRefresh)
  if (!token) {
    throw new Error('Netdisk access token is missing')
  }
  return token
}

/** Adds `Authorization: Bearer` from the caller token reader. */
export const authorizeBearer = (readToken: ReadAccessToken): AuthorizeHttpRequest =>
  async (request, context) => ({
    input: request.input,
    init: withHeader(request.init, 'Authorization', `Bearer ${await requireToken(readToken, context.forceRefresh)}`),
  })

/** Adds `Authorization: Basic`. Refresh is ignored. */
export const authorizeBasic = (username: string, password: string): AuthorizeHttpRequest => {
  const auth = `Basic ${btoa(`${username}:${password}`)}`
  return (request) => ({
    input: request.input,
    init: withHeader(request.init, 'Authorization', auth),
  })
}

/** Adds Baidu `access_token` on the URL and `User-Agent: pan.baidu.com`. */
export const authorizeBaidu = (readToken: ReadAccessToken): AuthorizeHttpRequest =>
  async (request, context) => {
    const url = new URL(requestUrl(request.input))
    url.searchParams.set('access_token', await requireToken(readToken, context.forceRefresh))
    return {
      input: url.toString(),
      init: withHeader(request.init, 'User-Agent', baiduUserAgent),
    }
  }

/** Sends through `authorize`, and retries once after HTTP 401 with `forceRefresh`. */
export const withAuthorizedHttpClient = (
  httpClient: IHttpClient,
  authorize: AuthorizeHttpRequest,
): IHttpClient => ({
  get: (url, options) => httpClient.get(url, options),
  post: (url, data, options) => httpClient.post(url, data, options),
  getRange: (url, range, options) => httpClient.getRange(url, range, options),
  fetch: async (input, init) => {
    const original = { input, init }
    const first = await authorize(original, { forceRefresh: false })
    const response = await httpClient.fetch(first.input, first.init)
    if (response.status !== 401) {
      return response
    }
    await response.body?.cancel()
    const retry = await authorize(original, { forceRefresh: true })
    return httpClient.fetch(retry.input, retry.init)
  },
})
