import type { IHttpClient } from '@foxycape/core/kernal/network/IHttpClient'
import { withAuthorizedHttpClient, type AuthorizeHttpRequest } from './authorize-http'

type DriveFetch = (input: string, init?: RequestInit) => Promise<Response>

/** Authenticated netdisk HTTP. The caller supplies authorize. */
export const createNetdiskRequest = (
  httpClient: IHttpClient,
  authorize: AuthorizeHttpRequest,
): DriveFetch => {
  const authorized = withAuthorizedHttpClient(httpClient, authorize)
  return (input, init) => authorized.fetch(input, init)
}
