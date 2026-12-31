import type { DriveRequest } from './sync-source'
import type { INetdiskCredentials } from '@/netdisk/INetdiskCredentials'
import type { OauthPlatform } from '@/user/types'

const send = (input: string, init: RequestInit | undefined, token: string) => {
  const headers = new Headers(init?.headers)
  headers.set('Authorization', `Bearer ${token}`)
  return fetch(input, { ...init, headers })
}

/** Authenticated netdisk HTTP. Token cache and 401 refresh stay in reader credentials. */
export const createNetdiskRequest = (
  credentials: INetdiskCredentials,
  platform: OauthPlatform,
): DriveRequest => {
  let token = ''
  let refreshing: Promise<string> | undefined

  const load = (forceRefresh: boolean) => {
    if (!forceRefresh && token) {
      return Promise.resolve(token)
    }
    refreshing ??= credentials
      .readAccessToken(platform, forceRefresh)
      .then((next) => {
        if (!next) {
          throw new Error('Netdisk access token is missing')
        }
        token = next
        return next
      })
      .finally(() => {
        refreshing = undefined
      })
    return refreshing
  }

  return async (input, init) => {
    const firstToken = await load(false)
    const first = await send(input, init, firstToken)
    if (first.status !== 401) {
      return first
    }
    await first.body?.cancel()
    const next = await load(true)
    return send(input, init, next)
  }
}
